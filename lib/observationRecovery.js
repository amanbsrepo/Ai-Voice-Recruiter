import { HumanMessage, SystemMessage } from '@langchain/core/messages';
import { z } from 'zod';
import { apiError, apiJSON, readJSON, RequestError, requireRecruiterSession } from './api.js';
import { freeLiveObservationModelId, validatedJSON } from './ai.js';
import { localObservationModelId } from './ai/localModel.js';
import { CheckpointError } from './agents/checkpointStorage.js';
import { interviewIdSchema } from './recruiterRecords.js';
import { liveDraft, liveVapiSettings } from './voice/live.js';
import { liveVoiceEnabled } from './voice/liveConfig.js';
import { finalizeVoiceAttempt, makeVoiceStore } from './voice/service.js';

const recoveryInput = z.strictObject({ attemptId: z.uuid() });
const probeOutput = z.strictObject({ ready: z.literal(true) });
const lease = z.object({
  status: z.literal('reserved'), claim: z.uuid(), call: z.uuid(),
  turns: z.array(z.unknown()).min(1).max(120), checkpointId: z.string().min(1).max(128), legacy: z.boolean(),
}).strict();

function zero(value) {
  return (typeof value === 'number' || (typeof value === 'string' && value.trim() !== '')) && Number(value) === 0;
}

export function freeRecoveryEndpoint(catalog, eligible) {
  const endpoint = catalog?.data?.endpoints?.find((row) => row.tag === 'decart/fp4');
  const zdr = eligible?.data?.some((row) =>
    row.model_id === freeLiveObservationModelId && row.tag === 'decart/fp4' &&
    (row.is_safety_retention ?? row.safety_retention) === false);
  return Boolean(zdr && endpoint?.status === 0 && zero(endpoint.pricing?.prompt) && zero(endpoint.pricing?.completion) &&
    zero(endpoint.pricing?.request ?? 0) && endpoint.supported_parameters?.includes('response_format'));
}

// Cache a failed preflight as well as a healthy one. It sends no interview data and spends no thread dispatch.
export function createRecoveryReadiness({ fetcher = fetch, now = Date.now, local = false } = {}) {
  let cached;
  let inFlight;

  async function check(model) {
    const get = async (path) => {
      const response = await fetcher('https://openrouter.ai/api/v1' + path, {
        cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(5000),
      });
      if (!response.ok) throw new Error('Observation catalog unavailable.');
      return response.json();
    };
    let status = 'provider_unavailable';
    let seconds = 60;
    try {
      if (!local) {
        const [catalog, zdr] = await Promise.all([get('/models/z-ai/glm-5.3%3Afree/endpoints'), get('/endpoints/zdr')]);
        if (!freeRecoveryEndpoint(catalog, zdr)) throw new Error('Observation route unavailable.');
      }
      const reply = await model.invoke({
        toChatMessages: () => [
          new SystemMessage('This is a synthetic service check. Return one JSON object.'),
          new HumanMessage('Return {"ready":true}.'),
        ],
      }, { signal: AbortSignal.timeout(local ? 20_000 : 11_000) });
      validatedJSON(reply.content, probeOutput);
      status = 'ready';
      seconds = 15;
    } catch (error) {
      if (error?.kind === 'provider_rate_limited') {
        status = 'provider_rate_limited';
        seconds = Math.max(seconds, error.retryDelaySeconds ?? 0);
      }
    }
    const retryAt = new Date(now() + seconds * 1000).toISOString();
    cached = { until: Date.parse(retryAt), value: status === 'ready' ? { status } : { status, retryAt } };
    return cached.value;
  }

  return (model) => {
    if (cached && now() < cached.until) return Promise.resolve(cached.value);
    inFlight ??= check(model).finally(() => { inFlight = undefined; });
    return inFlight;
  };
}

const providerReady = createRecoveryReadiness();
const localReady = createRecoveryReadiness({ local: true });

export async function recoverObservation(request, params) {
  if (!liveVoiceEnabled()) return apiJSON({ error: 'Observation recovery is unavailable.' }, 404);
  try {
    const recruiter = await requireRecruiterSession(request);
    const { interview_id } = await params;
    if (!recruiter || !interviewIdSchema.safeParse(interview_id).success) {
      throw new RequestError(404, 'Observation recovery not found.');
    }
    if (request.headers.get('origin') !== 'http://localhost:3000') {
      throw new RequestError(403, 'Invalid observation recovery origin.');
    }
    if (request.headers.get('content-type')?.split(';')[0].trim() !== 'application/json') {
      throw new RequestError(415, 'Expected a JSON recovery request.');
    }
    const { attemptId } = await readJSON(request, recoveryInput, 256);
    const settings = liveVapiSettings();
    const worker = process.env.VOICE_STAGE5_WORKER_TOKEN;
    if (!/^[a-f0-9]{64}$/.test(worker ?? '')) throw new RequestError(503, 'Observation recovery is unavailable.');
    const signal = AbortSignal.any([request.signal, AbortSignal.timeout(55_000)]);
    async function authorize(begin) {
      const { data, error } = await recruiter.db.rpc('request_observation_recovery', {
        p_worker: worker, p_interview: interview_id, p_attempt: attemptId, p_invitation: settings.invitation,
        p_org: settings.org, p_assistant: settings.assistant, p_begin: begin,
      }).abortSignal(signal);
      if (error || !data) throw new RequestError(503, 'Could not access the observation recovery.');
      if (data.status === 'denied') throw new RequestError(404, 'Observation recovery not found.');
      return data;
    }
    const allowed = await authorize(false);
    if (allowed.status !== 'ready') return apiJSON({ status: allowed.status, retryAt: allowed.retryAt });
    const draft = liveDraft();
    const local = draft.modelId === localObservationModelId;
    if (!local && draft.modelId !== freeLiveObservationModelId) {
      throw new RequestError(503, 'The approved free observation route is unavailable.');
    }
    if (allowed.needsModel) {
      const health = await (local ? localReady : providerReady)(draft.model);
      if (health.status !== 'ready') return apiJSON(health);
    }
    const reserved = await authorize(true);
    if (reserved.status !== 'reserved') return apiJSON({ status: reserved.status, retryAt: reserved.retryAt });
    const claim = lease.parse(reserved);
    const result = await finalizeVoiceAttempt(makeVoiceStore(signal, { live: true }), claim.call, {
      signal, recoveryClaim: { status: 'ok', claim: claim.claim, turns: claim.turns },
      liveDraft: { ...draft, recovery: { checkpointId: claim.checkpointId, legacy: claim.legacy } },
    });
    return apiJSON({ status: result.status });
  } catch (error) {
    if (error instanceof CheckpointError) return apiJSON({ error: 'Could not resume the original observation checkpoint.' }, 409);
    return apiError(error, 'Could not recover the observation draft.');
  }
}
