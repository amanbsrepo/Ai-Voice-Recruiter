import { timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { createPublicDatabase, RequestError } from '../api.js';
import { observeInterview } from '../agents/observations.js';
import { durableObservationsEnabled, runDurableObservation } from '../agents/durableObservations.js';
import { observationReviewEnabled, queueObservationReview } from '../agents/observationReview.js';
import { validateObservations } from '../contracts.js';
import { normalizeProviderPacket } from './protocol.js';
import { runVoiceTool } from './tools.js';
import { liveVoiceEnabled } from './liveConfig.js';

const secret = /^[a-f0-9]{64}$/;
export const candidateVoiceCookie = 'candidate_invitation_session';

export function phase5Enabled(env = process.env) {
  return env.NODE_ENV === 'development' && env.VOICE_PHASE5_LOCAL === 'true' &&
    env.NEXT_PUBLIC_PHASE1A_OFFLINE !== 'true' &&
    /^http:\/\/127\.0\.0\.1:[0-9]{1,5}\/?$/.test(env.NEXT_PUBLIC_SUPABASE_URL ?? '');
}

export function authenticateVoiceProvider(header, expected = process.env.VOICE_PHASE5_PROVIDER_TOKEN) {
  const received = header?.match(/^Bearer ([a-f0-9]{64})$/i)?.[1];
  return Boolean(received && expected?.length === 64 && secret.test(expected) &&
    timingSafeEqual(Buffer.from(received), Buffer.from(expected)));
}

export function makeVoiceStore(signal, { live = false } = {}) {
  const worker = (live ? process.env.VOICE_STAGE5_WORKER_TOKEN : process.env.VOICE_PHASE5_WORKER_TOKEN) ?? '';
  if (!(live ? liveVoiceEnabled() : phase5Enabled()) || !secret.test(worker)) {
    throw new RequestError(503, 'Durable voice is unavailable.');
  }
  const db = createPublicDatabase();
  async function rpc(name, args, internal = true) {
    const request = db.rpc(name, internal ? { ...args, p_worker: worker } : args);
    const { data, error } = await (signal ? request.abortSignal(signal) : request);
    if (error || data === null || data === undefined) {
      throw new RequestError(503, 'Could not access the interview session.');
    }
    return data;
  }
  return {
    candidate: (args) => rpc('voice_candidate', args, false),
    event: (args) => rpc('voice_event', args),
    context: (args) => rpc('voice_context', args),
    progress: (args) => rpc('voice_progress', args),
    finish: (args) => rpc('voice_finish', args),
    ...(live ? {
      liveAttempt: (args) => rpc('voice_live_attempt', args),
      liveBound: (args) => rpc('voice_live_bound', args),
      liveJobs: (args) => rpc('voice_live_jobs', args),
    } : {}),
  };
}

export async function processVoicePacket(store, input, snapshotRevision) {
  const packet = normalizeProviderPacket(input);
  if (packet.calls) {
    if ((await store.context({ p_call: packet.call })).status !== 'ok') throw new RequestError(404, 'Voice session not found.');
    const results = [];
    for (const call of packet.calls) {
      const result = await runVoiceTool(store, packet.call, call);
      if (result.status === 'denied') throw new RequestError(404, 'Voice session not found.');
      results.push({ name: call.function.name, toolCallId: call.id, result: JSON.stringify(result) });
    }
    return { results };
  }
  const result = await store.event({
    p_call: packet.call, p_kind: packet.kind, p_ms: packet.ms, p_payload: packet.payload ?? {},
    ...(snapshotRevision === undefined ? {} : { p_revision: snapshotRevision }),
  });
  if (result.status === 'denied') throw new RequestError(404, 'Voice session not found.');
  if (result.status === 'invalid_event') throw new RequestError(400, 'Invalid voice provider event.');
  return result;
}

const claimedTranscript = z.array(z.object({
  id: z.string().uuid(), role: z.enum(['user', 'assistant']), text: z.string().min(1).max(3000),
}).strict()).max(120);

export async function finalizeVoiceAttempt(store, call, { signal, graph, liveDraft, recoveryClaim } = {}) {
  const claim = recoveryClaim ?? await store.finish({ p_call: call, p_action: 'claim' });
  if (claim.status !== 'ok') return { status: claim.status, modelDispatches: 0 };
  const finish = (action, report) => store.finish({
    p_call: call, p_action: action, p_claim: claim.claim, ...(report ? { p_report: report } : {}),
  });
  try {
    const snapshot = claimedTranscript.parse(claim.turns);
    if (liveDraft || (!graph && observationReviewEnabled())) {
      const queued = await queueObservationReview({ call, claim: claim.claim }, snapshot, { signal, draft: liveDraft });
      if (queued.status === 'insufficient_evidence') {
        return { ...await finish('incomplete'), modelDispatches: queued.modelDispatches };
      }
      if (liveDraft && queued.status === 'failed') {
        return { ...await finish('fail_draft'), modelDispatches: queued.modelDispatches };
      }
      await finish('release');
      return { ...queued, status: queued.status === 'pending' ? 'review_pending' : 'retry' };
    }
    const turns = snapshot.map(({ role, text }) => ({ role, text }));
    const result = !graph && durableObservationsEnabled()
      ? await runDurableObservation({ call, claim: claim.claim }, { signal })
      : await (graph ?? observeInterview)(turns, { scope: { kind: 'offline' }, signal });
    const modelDispatches = result.diagnostics.dispatchCount;
    if (result.status === 'insufficient_evidence') return { ...await finish('incomplete'), modelDispatches };
    const checked = result.status === 'completed' ? validateObservations(result.value, turns) : null;
    if (!checked?.observations.length) return { ...await finish('release'), modelDispatches };
    const report = {
      ...checked,
      observations: checked.observations.map((item) => ({ ...item, turnId: snapshot[item.turn - 1].id })),
    };
    const published = await finish('publish', report);
    if (published.status === 'invalid_report') return { ...await finish('release'), modelDispatches };
    return { ...published, modelDispatches };
  } catch (error) {
    // A disconnected request can leave a lease, which becomes claimable again after expiry.
    await finish('release').catch(() => {});
    throw error;
  }
}
