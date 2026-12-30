import { z } from 'zod';
import { apiError, apiJSON, readJSON, RequestError } from '@/lib/api';
import { candidateVoiceCookie, makeVoiceStore, phase5Enabled } from '@/lib/voice/service';
import { simulateVoiceAction } from '@/lib/voice/simulator';
import { liveVoiceEnabled } from '@/lib/voice/liveConfig';
import { createBoundWebCall, liveAttemptScope, liveVapiSettings, progressLiveObservation } from '@/lib/voice/live';

export const runtime = 'nodejs';

const scopeSchema = z.object({ p_interview: z.string().uuid(), p_session: z.string().regex(/^[a-f0-9]{64}$/) }).strict();
const actionSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('create'), consent: z.literal(true) }).strict(),
  z.object({ action: z.literal('start') }).strict(),
  z.object({ action: z.literal('answer'), question: z.number().int().min(1).max(20) }).strict(),
  z.object({ action: z.literal('advance'), question: z.number().int().min(1).max(20) }).strict(),
  z.object({ action: z.literal('interrupt') }).strict(),
  z.object({ action: z.literal('finish') }).strict(),
]);

async function handle(request, { params }, mutate = false) {
  const live = liveVoiceEnabled();
  if (!live && !phase5Enabled()) return apiJSON({ error: 'Durable voice sessions are unavailable.' }, 404);
  try {
    const { interview_id } = await params;
    const parsed = scopeSchema.safeParse({ p_interview: interview_id, p_session: request.cookies.get(candidateVoiceCookie)?.value });
    if (!parsed.success) throw new RequestError(404, 'Interview session not found.');
    const signal = AbortSignal.any([request.signal, AbortSignal.timeout(mutate ? 55_000 : 3000)]);
    const store = makeVoiceStore(signal, { live });
    let action;
    if (mutate) {
      const host = request.headers.get('host') ?? '';
      if (!/^(?:127\.0\.0\.1|localhost):[0-9]{1,5}$/.test(host) || request.headers.get('origin') !== 'http://' + host) {
        throw new RequestError(403, 'Invalid interview request origin.');
      }
      if (request.headers.get('content-type')?.split(';')[0].trim() !== 'application/json') {
        throw new RequestError(415, 'Expected a JSON interview action.');
      }
      action = await readJSON(request, actionSchema, 512);
      if (!live && action.action !== 'create') return apiJSON(await simulateVoiceAction(store, parsed.data, action, signal));
    }
    if (live) {
      const settings = liveVapiSettings();
      const scope = liveAttemptScope(settings, interview_id, parsed.data.p_session);
      if (action?.action === 'start') {
        return apiJSON({ join: await createBoundWebCall(store, scope, settings, { signal }) }, 201);
      }
      if (action && !['create', 'finish'].includes(action.action)) throw new RequestError(400, 'Unsupported live action.');
      let result = await store.liveAttempt({ ...scope, p_action: action?.action === 'create' ? 'create' : 'read' });
      if (result.status === 'denied') throw new RequestError(404, 'Interview session not found.');
      if (['conflict', 'invalid_plan'].includes(result.status)) throw new RequestError(409, 'This interview attempt is unavailable.');
      if (action?.action === 'finish' && result.call) {
        await progressLiveObservation({ callId: result.call, recover: true, signal });
        result = await store.liveAttempt({ ...scope, p_action: 'read' });
        if (result.status === 'denied') throw new RequestError(404, 'Interview session not found.');
      }
      return apiJSON({ status: result.status, attempt: result.attempt, startReserved: result.startReserved });
    }
    const result = await store.candidate({ ...parsed.data, p_consent: action?.consent === true });
    if (result.status === 'denied') throw new RequestError(404, 'Interview session not found.');
    if (result.status === 'invalid_plan') throw new RequestError(409, 'This interview has no approved voice plan.');
    return apiJSON(result);
  } catch (error) {
    return apiError(error, 'Could not load or update the interview attempt.');
  }
}

export function GET(request, options) { return handle(request, options); }
export function POST(request, options) { return handle(request, options, true); }
