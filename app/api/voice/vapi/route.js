import { after } from 'next/server';
import { apiError, apiJSON, readBody, readJSON, RequestError } from '@/lib/api';
import { voiceLimits } from '@/lib/voice/protocol';
import { authenticateVoiceProvider, makeVoiceStore, phase5Enabled, processVoicePacket } from '@/lib/voice/service';
import { z } from 'zod';
import { liveVoiceEnabled } from '@/lib/voice/liveConfig';
import { liveVapiSettings, processLiveVoiceEvent, progressLiveObservation, verifyLiveWebhook } from '@/lib/voice/live';

export const runtime = 'nodejs';

export async function POST(request) {
  const live = liveVoiceEnabled();
  if (!live && !phase5Enabled()) return apiJSON({ error: 'Voice callbacks are unavailable.' }, 404);
  if (!live && !authenticateVoiceProvider(request.headers.get('authorization'))) {
    return apiJSON({ error: 'Unauthorized voice callback.' }, 401);
  }
  if (request.headers.get('content-type')?.split(';')[0].trim() !== 'application/json') {
    return apiJSON({ error: 'Expected a JSON voice event.' }, 415);
  }
  try {
    const signal = AbortSignal.any([request.signal, AbortSignal.timeout(3000)]);
    if (live) {
      const settings = liveVapiSettings();
      const body = await readBody(request, voiceLimits.bodyBytes);
      if (!verifyLiveWebhook(body, request.headers, settings.webhookSecret)) {
        return apiJSON({ error: 'Unauthorized voice callback.' }, 401);
      }
      let message;
      try {
        ({ message } = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(body)));
      } catch {
        throw new RequestError(400, 'Invalid voice provider event.');
      }
      const result = await processLiveVoiceEvent(makeVoiceStore(signal, { live: true }), settings, message);
      if (message.type === 'end-of-call-report' && ['accepted', 'ignored', 'waiting'].includes(result.status)) {
        const callId = message.call.id;
        after(() => progressLiveObservation({ callId, recover: result.status === 'waiting',
          signal: AbortSignal.timeout(55_000) }).catch(() => {}));
      }
      return apiJSON(result);
    }
    const input = await readJSON(request, z.unknown(), voiceLimits.bodyBytes);
    return apiJSON(await processVoicePacket(makeVoiceStore(signal), input));
  } catch (error) {
    return apiError(error, 'Could not process this voice event.');
  }
}
