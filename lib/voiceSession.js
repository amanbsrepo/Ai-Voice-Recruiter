import { z } from 'zod';
import { MAX_FEEDBACK_CHARS } from './contracts.js';

export const liveVoiceTestSeconds = 120;

const approvedQuestions = z.array(z.object({
  question: z.string().trim().min(1).max(350),
}).strict()).min(1).max(20);

export function savedAssistantCall(assistantId, interview) {
  const id = z.uuid().parse(assistantId);
  const questions = approvedQuestions.parse(interview?.questionList);
  return [id, {
    variableValues: { approvedQuestions: JSON.stringify(questions.map(({ question }) => question)) },
  }];
}

function toTurn(item) {
  const role = item?.role === 'bot' ? 'assistant' : item?.role;
  const text = item?.text ?? item?.message ?? item?.content;
  return (role === 'assistant' || role === 'user') && typeof text === 'string' && text.trim()
    ? { role, text: text.trim().slice(0, 3000) }
    : null;
}

export function createVoiceSession(client, { onState, onComplete, onSpeech = () => {}, onTranscript, onMute, duration, now = Date.now,
  startTimeout = 30_000, finalTimeout = 1800, stopTimeout = 5000, connect = (...args) => client.start(...args) }) {
  let status = 'idle';
  let startedAt;
  let endedAt;
  let timer;
  let snapshot = [];
  const finalTurns = [];
  const transcriptEvents = new Set();
  let activeStart;
  let closed = false;

  function transition(next, detail) {
    status = next;
    onState(next, detail);
  }

  function complete() {
    if (status !== 'ending') return;
    clearTimeout(timer);
    transition('complete');
    const turns = finalTurns.filter(({ role }) => role === 'user').length > snapshot.filter(({ role }) => role === 'user').length
      ? finalTurns : snapshot.length ? snapshot : finalTurns;
    const length = turns.reduce((total, turn) => total + turn.text.length, 0);
    onComplete({
      turns: length > MAX_FEEDBACK_CHARS ? [] : turns,
      durationSeconds: startedAt === undefined ? 0 : Math.max(0, Math.floor((endedAt - startedAt) / 1000)),
    });
  }

  function fail(message) {
    if (closed || ['complete', 'failed'].includes(status)) return;
    clearTimeout(timer);
    onSpeech(false);
    transition('failed', message);
    void Promise.resolve().then(() => client.stop()).catch(() => {});
  }

  function ended() {
    if (!['active', 'stopping', 'connecting'].includes(status)) return;
    clearTimeout(timer);
    if (startedAt === undefined) {
      fail('The call ended before it connected. Try starting it again.');
      return;
    }
    endedAt = now();
    onSpeech(false);
    transition('ending');
    timer = setTimeout(complete, finalTimeout);
  }

  const handlers = {
    'call-start': () => {
      if (status !== 'connecting') return;
      clearTimeout(timer);
      startedAt = now();
      transition('active', startedAt);
      if (duration) timer = setTimeout(stop, duration);
    },
    'call-end': ended,
    'daily-participant-updated': (participant) => {
      if (participant?.local && typeof participant.audio === 'boolean' && ['connecting', 'active'].includes(status)) {
        onMute?.(!participant.audio);
      }
    },
    'speech-start': () => { if (status === 'active') onSpeech(true); },
    'speech-end': () => { if (status === 'active') onSpeech(false); },
    message: (data) => {
      if (data?.type === 'status-update' && data.status === 'ended') {
        if (typeof data.endedReason === 'string' &&
            /^(?:pipeline-error|call\.(?:start|in-progress)\.error|assistant-error)/.test(data.endedReason)) {
          fail('The voice provider ended the call with an error. Check the Vapi call details.');
        } else if (status === 'connecting') {
          ended();
        } else {
          stop();
        }
        return;
      }
      if (!['active', 'stopping', 'ending'].includes(status)) return;
      const history = data?.messagesOpenAIFormatted ?? data?.messages ?? data?.conversation;
      if (Array.isArray(history) && history.length <= 300) {
        const turns = history.map(toTurn).filter(Boolean);
        if (turns.length && turns.length <= 120 && turns.length >= snapshot.length) snapshot = turns;
      } else if (!data?.isFiltered && (data?.type === 'transcript[transcriptType="final"]' ||
          data?.type === "transcript[transcriptType='final']" ||
          (data?.type === 'transcript' && data.transcriptType === 'final'))) {
        const turn = toTurn({ role: data.role, text: data.transcript });
        if (!turn || finalTurns.length >= 120) return;
        if (Number.isFinite(data.timestamp)) {
          const key = JSON.stringify([data.timestamp, turn.role, turn.text]);
          if (transcriptEvents.has(key)) return;
          transcriptEvents.add(key);
        }
        finalTurns.push(turn);
        onTranscript?.(turn.role);
      }
    },
    error: (failure) => {
      const code = String(failure?.error?.type ?? failure?.error?.name ?? failure?.type ?? failure?.name ?? '');
      const statusCode = failure?.error?.status ?? failure?.status ?? failure?.error?.error?.statusCode;
      const providerMessage = Number.isInteger(statusCode) ? {
        400: 'Vapi rejected the assistant configuration.',
        401: 'Vapi did not authorize this call. Check the public key.',
        402: 'Vapi reported a billing or credit limit.',
        403: 'Vapi did not authorize this call. Check the public key, allowed origin, and assistant.',
        404: 'Vapi could not find the configured assistant.',
        429: 'Vapi is rate limiting this call.',
      }[statusCode] : undefined;
      fail(providerMessage ?? (/permission|notallowed|microphone/i.test(code)
        ? 'Microphone access is unavailable. Check browser permissions and try again.'
        : 'The voice connection failed. Check your connection and try again.'));
    },
  };

  for (const [event, handler] of Object.entries(handlers)) client.on(event, handler);

  async function start(...options) {
    if (closed || status !== 'idle') return;
    transition('connecting');
    timer = setTimeout(() => fail('The call timed out before connecting.'), startTimeout);
    activeStart = Promise.resolve().then(() => closed || status !== 'connecting' ? undefined : connect(...options));
    try {
      await activeStart;
    } catch (failure) {
      handlers.error(failure);
    } finally {
      if (closed || status === 'failed') void Promise.resolve().then(() => client.stop()).catch(() => {});
    }
  }

  function stop() {
    if (status !== 'active') return;
    clearTimeout(timer);
    transition('stopping');
    timer = setTimeout(() => fail('The voice service did not confirm the call ended.'), stopTimeout);
    void Promise.resolve().then(() => client.stop()).catch(() => fail('Could not stop the voice call.'));
  }

  function dispose() {
    if (closed) return;
    closed = true;
    clearTimeout(timer);
    for (const [event, handler] of Object.entries(handlers)) client.off(event, handler);
    if (activeStart && !['complete', 'ending'].includes(status)) {
      void Promise.resolve().then(() => client.stop()).catch(() => {});
    }
    status = 'disposed';
  }

  return { start, stop, dispose };
}
