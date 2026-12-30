import { AIMessage } from '@langchain/core/messages';
import { RunnableLambda } from '@langchain/core/runnables';
import { createOpenRouterToolTransport } from '../../lib/ai.js';
import { taskOutput } from './phase2.mjs';

export const offline = { kind: 'offline' };
export const jobTool = 'get_job_requirements';
export const evidenceTool = 'get_resume_evidence';
export const fixtureModel = RunnableLambda.from((prompt) => {
  const context = JSON.parse(prompt.toChatMessages().at(-1).content);
  return new AIMessage({ content: JSON.stringify(taskOutput(context)) });
});

export function nativeCall(name, ids, id = 'call-example') {
  return { id, type: 'function', function: {
    name, arguments: typeof ids === 'string' ? ids : JSON.stringify({ ids }),
  } };
}

export function requestCalls(...calls) {
  return { choices: [{ finish_reason: 'tool_calls', message: { role: 'assistant', content: null, tool_calls: calls } }] };
}

export function finalPlan({ requirements = ['Q1'], evidence = [], type = 'Technical', question = 'How would you test a queue metric?' } = {}) {
  return { interviewQuestions: [{ question, type, requirementIds: requirements, evidenceIds: evidence }] };
}

export function finish(plan = finalPlan()) {
  return { choices: [{ finish_reason: 'stop', message: {
    role: 'assistant', content: typeof plan === 'string' ? plan : JSON.stringify(plan),
  } }] };
}

export function scriptedTransport(replies, observe = () => {}) {
  let count = 0;
  return createOpenRouterToolTransport({
    env: { OPENROUTER_TOOL_MODEL: 'synthetic-model' },
    client: { chat: { completions: { async create(payload, options) {
      const index = count++;
      observe(payload, options, index);
      if (index >= replies.length) throw new Error('Unexpected fixture dispatch');
      const reply = replies[index];
      return typeof reply === 'function' ? reply(payload) : structuredClone(reply);
    } } } },
  });
}

export function plannerOptions(replies, observe) {
  return { scope: offline, model: fixtureModel, plannerMode: 'tools', toolTransport: scriptedTransport(replies, observe) };
}

export const toolEvents = (result) => result.diagnostics.events.filter(({ kind }) => kind === 'tool');
export const toolResults = (payload) => payload.messages.filter(({ role }) => role === 'tool');
