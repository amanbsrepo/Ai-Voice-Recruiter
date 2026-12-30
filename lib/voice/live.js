import { createHmac, timingSafeEqual } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { z } from 'zod';
import { readBody, RequestError } from '../api.js';
import { createOpenRouterModel } from '../ai.js';
import { createLocalModel, localObservationModelId } from '../ai/localModel.js';
import { liveObservationModelIds } from '../agents/durableObservations.js';
import { isOffScope, minimizeSource } from '../evidenceSafety.js';
import { liveVoiceEnabled } from './liveConfig.js';
import { voiceLimits } from './protocol.js';
import { finalizeVoiceAttempt, makeVoiceStore, processVoicePacket } from './service.js';

const id = z.uuid();
const api = 'https://api.vapi.ai';
const stageOrigin = 'http://localhost:3000';
const maxClockSkew = 5 * 60_000;
const transcriptSettleMs = 15_000;
const notFound = () => new RequestError(404, 'Voice session not found.');
const unavailable = () => new RequestError(503, 'Staging voice is unavailable.');

export function liveVapiSettings(env = process.env) {
  const ids = z.tuple([id, id, id]).safeParse([
    env.VOICE_STAGE5_VAPI_ORG_ID, env.VOICE_STAGE5_VAPI_ASSISTANT_ID, env.VOICE_STAGE5_INVITATION_ID,
  ]);
  if (!liveVoiceEnabled(env) || !ids.success || env.VOICE_STAGE5_VAPI_ASSISTANT_ID === env.NEXT_PUBLIC_VAPI_ASSISTANT_ID ||
      !env.VOICE_STAGE5_VAPI_PRIVATE_KEY?.trim() ||
      !/^[a-f0-9]{64}$/.test(env.VOICE_STAGE5_WEBHOOK_SECRET ?? '')) throw unavailable();
  const [org, assistant, invitation] = ids.data;
  return { org, assistant, invitation, key: env.VOICE_STAGE5_VAPI_PRIVATE_KEY.trim(),
    webhookSecret: env.VOICE_STAGE5_WEBHOOK_SECRET };
}

export function verifyLiveWebhook(bytes, headers, secret, now = Date.now()) {
  const timestamp = headers.get('x-timestamp') ?? '';
  const signature = headers.get('x-signature') ?? '';
  if (!/^[a-f0-9]{64}$/.test(secret ?? '') || !/^\d{13}$/.test(timestamp) ||
      !/^[a-f0-9]{64}$/.test(signature) || Math.abs(Number(timestamp) - now) > maxClockSkew) return false;
  const expected = createHmac('sha256', secret).update(timestamp + '.').update(bytes).digest();
  return timingSafeEqual(Buffer.from(signature, 'hex'), expected);
}

export function liveAttemptScope(settings, interview, session) {
  return { p_interview: interview, p_session: session, p_invitation: settings.invitation,
    p_org: settings.org, p_assistant: settings.assistant };
}

function callMatches(call, settings) {
  return id.safeParse(call?.id).success && call.type === 'webCall' &&
    call.orgId === settings.org && call.assistantId === settings.assistant;
}

async function providerRequest(path, settings, options, fetcher) {
  const { signal, origin, ...request } = options;
  const operation = path === '/call/web' ? 'create_web_call' : path.startsWith('/assistant/') ? 'check_assistant' : 'get_call';
  const timeout = AbortSignal.timeout(9000);
  try {
    const response = await fetcher(api + path, {
      ...request, signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
      headers: { Authorization: `Bearer ${settings.key}`, 'Content-Type': 'application/json',
        ...(origin ? { Origin: origin } : {}) },
      cache: 'no-store', redirect: 'error',
    });
    if (!response.ok) {
      console.warn('stage5_vapi_request_failed', { operation, status: response.status });
      throw new RequestError(502, 'Vapi did not confirm the request.');
    }
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(await readBody(response, voiceLimits.bodyBytes)));
  } catch (error) {
    if (error instanceof RequestError && error.status === 502) throw error;
    console.warn('stage5_vapi_request_failed', { operation,
      reason: timeout.aborted ? 'timeout' : signal?.aborted ? 'cancelled' : 'unreadable_response' });
    throw new RequestError(502, 'Vapi did not confirm the request.');
  }
}

function stageWebToken(settings) {
  const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const header = encode({ alg: 'HS256', typ: 'JWT' });
  const payload = encode({
    orgId: settings.org, exp: Math.floor(Date.now() / 1000) + 30,
    token: { tag: 'public', restrictions: {
      allowedOrigins: [stageOrigin], allowedAssistantIds: [settings.assistant], allowTransientAssistant: false,
    } },
  });
  const unsigned = header + '.' + payload;
  const signature = createHmac('sha256', settings.key).update(unsigned).digest('base64url');
  return unsigned + '.' + signature;
}

function checkedWebAssistant(assistant, settings, duration) {
  const artifacts = assistant?.artifactPlan;
  const callback = URL.parse(assistant?.server?.url ?? '');
  if (assistant?.id !== settings.assistant || assistant.orgId !== settings.org ||
      assistant.maxDurationSeconds !== duration || artifacts?.recordingEnabled !== false ||
      artifacts.videoRecordingEnabled !== false || artifacts.loggingEnabled !== false ||
      artifacts.pcapEnabled !== false || artifacts.transcriptPlan?.enabled !== true ||
      callback?.protocol !== 'https:' || callback.pathname !== '/api/voice/vapi' ||
      callback.port || callback.username || callback.password || callback.search || callback.hash ||
      !id.safeParse(assistant.server.credentialId).success) {
    throw new RequestError(503, 'The staging Vapi assistant did not pass its safety checks.');
  }
}

function joinDescriptor(call) {
  try {
    const url = new URL(call.webCallUrl ?? call.transport?.callUrl);
    if (url.protocol !== 'https:' || !url.hostname.endsWith('.daily.co') || url.username || url.password ||
        url.port || call.artifactPlan?.recordingEnabled || call.artifactPlan?.videoRecordingEnabled ||
        call.transport?.videoRecordingStartMode === 'server') throw new Error();
    const token = z.string().min(1).max(4096).optional().parse(call.transport?.callToken ?? undefined);
    return { webCallUrl: url.href, ...(token ? { transport: { callToken: token } } : {}) };
  } catch {
    throw new RequestError(502, 'Vapi did not return a supported browser join configuration.');
  }
}

export async function createBoundWebCall(store, scope, settings, { signal, fetcher = fetch } = {}) {
  const reservation = await store.liveAttempt({ ...scope, p_action: 'reserve' });
  if (['denied', 'none'].includes(reservation.status)) throw notFound();
  if (reservation.status !== 'reserved') throw new RequestError(409, 'A call has already been requested for this attempt.');
  if (!id.safeParse(reservation.reservation).success || reservation.durationSeconds !== 120) throw unavailable();
  const assistant = await providerRequest('/assistant/' + settings.assistant, settings, { signal }, fetcher);
  checkedWebAssistant(assistant, settings, reservation.durationSeconds);
  // An uncertain provider response leaves the reservation in place. It is never a reason to redial.
  const call = await providerRequest('/call/web', { ...settings, key: stageWebToken(settings) }, {
    method: 'POST', signal, origin: stageOrigin, body: JSON.stringify({
      assistantId: settings.assistant,
      ...(typeof assistant.latestVersion === 'string' && /^v[1-9][0-9]*$/.test(assistant.latestVersion)
        ? { assistantVersion: assistant.latestVersion } : {}),
      roomDeleteOnUserLeaveEnabled: true,
      assistantOverrides: { variableValues: { stage5Reservation: reservation.reservation } },
    }),
  }, fetcher);
  if (!callMatches(call, settings)) throw new RequestError(502, 'Vapi did not confirm the expected call identity.');
  const join = joinDescriptor(call);
  const bound = await store.liveAttempt({ ...scope, p_action: 'bind', p_reservation: reservation.reservation, p_call: call.id });
  if (bound.status !== 'bound') throw new RequestError(409, 'The call could not be bound to this attempt.');
  return join;
}

function safeTurn(text) {
  if (typeof text !== 'string' || isOffScope(text)) return '';
  const safe = minimizeSource(text).trim();
  return safe.replaceAll('█', '').trim() ? safe : '';
}

function canonicalMessages(messages) {
  if (!Array.isArray(messages)) return null;
  return messages.flatMap((item) => {
    if (!['bot', 'assistant', 'user'].includes(item?.role) || item.isFiltered === true) return [];
    const time = Number.isFinite(item.time) ? Math.floor(item.time) : NaN;
    if (typeof item.message !== 'string' || !Number.isSafeInteger(time)) {
      throw new RequestError(400, 'The provider returned an invalid transcript turn.');
    }
    const message = safeTurn(item.message);
    return message ? [{ role: item.role, message, time }] : [];
  }).sort((a, b) => a.time - b.time);
}

export async function processLiveVoiceEvent(store, settings, message) {
  const call = message?.call;
  if (!callMatches(call, settings) ||
      !await store.liveBound({ p_call: call.id, p_org: settings.org, p_assistant: settings.assistant })) throw notFound();
  const reducedCall = { id: call.id };
  const started = Date.parse(call.startedAt);
  const isTranscript = typeof message.type === 'string' && message.type.startsWith('transcript');
  if (Number.isFinite(started) && (message.type === 'tool-calls' || isTranscript)) {
    await processVoicePacket(store, { message: { type: 'status-update', status: 'in-progress', call: reducedCall, timestamp: started } });
  }
  if (message.type === 'end-of-call-report') {
    // Vapi can embed an incomplete copy of the call here, so its status is not proof either way.
    // Without an end time, the caller reads the full call from Vapi instead.
    if (!Number.isFinite(Date.parse(message.endedAt ?? call.endedAt))) return { status: 'waiting' };
    const messages = canonicalMessages(message.artifact?.messages);
    if (!messages) return { status: 'waiting' };
    return processVoicePacket(store, { message: {
      type: message.type, call: reducedCall, timestamp: message.timestamp, artifact: { messages },
    } });
  }
  if (isTranscript) {
    if (message.isFiltered || message.transcriptType === 'partial') return { status: 'ignored' };
    const transcript = safeTurn(message.transcript);
    return transcript ? processVoicePacket(store, { message: {
      type: message.type, call: reducedCall, timestamp: message.timestamp, transcriptType: message.transcriptType,
      role: message.role, transcript,
    } }) : { status: 'ignored' };
  }
  return processVoicePacket(store, { message: { ...message, call: reducedCall } });
}

export function liveDraft(env = process.env) {
  const modelId = env.VOICE_STAGE5_OBSERVATION_MODEL;
  if (modelId === localObservationModelId) return { modelId, recruiterControlled: true, model: createLocalModel() };
  if (!liveObservationModelIds.includes(modelId) || !env.OPENROUTER_API_KEY) throw unavailable();
  return { modelId, recruiterControlled: true, model: createOpenRouterModel({
    privateObservation: true, env: { ...env, OPENROUTER_MODEL: modelId,
      OPENROUTER_REASONING_ENABLED: 'false', OPENROUTER_MAX_TOKENS: '1000' },
  }) };
}

// Vapi marks a call as ended before its last turns reach the transcript. Reading too early would
// store a shortened transcript as final, so wait for it to settle and read the call again.
export async function readFinishedCall(callId, settings, { signal, fetcher = fetch, now = Date.now, wait = sleep } = {}) {
  const read = async () => {
    const call = await providerRequest('/call/' + id.parse(callId), settings, { signal }, fetcher);
    if (call.id !== callId || !callMatches(call, settings)) throw notFound();
    return call;
  };
  let call = await read();
  const remaining = Date.parse(call.endedAt) + transcriptSettleMs - now();
  if (call.status === 'ended' && remaining > 0) {
    await wait(Math.min(remaining, transcriptSettleMs), undefined, { signal });
    call = await read();
  }
  return call.status === 'ended' && Array.isArray(call.artifact?.messages) && call.artifact.messages.length ? call : null;
}

export async function progressLiveObservation({ callId, recover = false, signal } = {}) {
  const settings = liveVapiSettings();
  const store = makeVoiceStore(signal, { live: true });
  const args = { p_invitation: settings.invitation, ...(callId ? { p_call: callId } : {}) };
  let job = await store.liveJobs({ ...args, p_recover: recover });
  if (job.status === 'recover') {
    const call = await readFinishedCall(job.call, settings, { signal });
    if (!call) return { status: 'waiting' };
    await processLiveVoiceEvent(store, settings, { type: 'end-of-call-report', call, artifact: call.artifact,
      timestamp: Date.now() });
    job = await store.liveJobs(args);
  }
  if (job.status !== 'ready') return { status: job.status };
  return finalizeVoiceAttempt(store, id.parse(job.call), { signal, liveDraft: liveDraft() });
}
