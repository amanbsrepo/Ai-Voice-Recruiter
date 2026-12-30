import { RequestError } from '../api.js';
import { syntheticVoiceAnswer } from '../mockVoice.js';
import { finalizeVoiceAttempt, processVoicePacket } from './service.js';

function providerSimulator(store, call) {
  const send = (fields, revision) => processVoicePacket(store, { message: { call: { id: call }, ...fields } }, revision);
  return {
    status: (status) => send({ type: 'status-update', status }),
    transcript: (role, transcript, timestamp, transcriptType = 'final') =>
      send({ type: 'transcript', role, transcript, timestamp, transcriptType }),
    report: (messages, revision) => send({
      type: 'end-of-call-report', timestamp: Math.max(Date.now(), ...messages.map(({ time }) => time)),
      artifact: { messages },
    }, revision),
    async tool(name, id, args) {
      const response = await send({ type: 'tool-calls', toolCallList: [{
        id, type: 'function', function: { name, arguments: args },
      }] });
      return JSON.parse(response.results[0].result);
    },
  };
}

export async function simulateVoiceAction(store, scope, action, signal) {
  const context = await store.context(scope);
  if (context.status !== 'ok') throw new RequestError(404, 'Interview session not found.');
  const { call, attempt, questionAtMs } = context;
  const provider = providerSimulator(store, call);
  let result;

  if (action.action === 'start') {
    await provider.status('in-progress');
  } else if (action.action === 'answer') {
    if (attempt.status !== 'active' || action.question !== attempt.questionIndex || !attempt.question ||
      !context.remainingSeconds) throw new RequestError(409, 'This question is no longer available.');
    const answer = syntheticVoiceAnswer(attempt.question);
    // Deliver the answer before its question packet and replay the final answer.
    await provider.transcript('user', answer.slice(0, 18), questionAtMs + 1, 'partial');
    await provider.transcript('user', answer, questionAtMs + 1);
    await provider.transcript('bot', attempt.question, questionAtMs);
    await provider.transcript('user', answer, questionAtMs + 1);
    result = await provider.tool('request_follow_up', 'mock-follow-up-' + action.question, { currentQuestion: action.question });
    if (result.status === 'ok') await provider.transcript('bot', result.question, questionAtMs + 2);
  } else if (action.action === 'advance') {
    result = await provider.tool('get_next_question', 'mock-next-' + action.question, { currentQuestion: action.question });
  } else if (action.action === 'interrupt') {
    await store.event({ p_call: call, p_kind: 'interrupt', p_ms: Date.now() });
  } else if (action.action === 'finish') {
    await provider.status('ended');
    await provider.status('ended');
    for (let retry = 0; retry < 2; retry++) {
      const snapshot = await store.finish({ p_call: call, p_action: 'snapshot' });
      if (snapshot.status !== 'ok') break;
      const messages = snapshot.turns.map(({ role, text, ms }) => ({ role, message: text, time: ms }));
      if ((await provider.report(messages, snapshot.revision)).status !== 'conflict') break;
    }
    result = await finalizeVoiceAttempt(store, call, { signal });
  }

  const updated = await store.candidate({ ...scope, p_consent: false });
  if (updated.status !== 'ok') throw new RequestError(404, 'Interview session not found.');
  return { ...updated, ...(result ? { actionStatus: result.status } : {}) };
}
