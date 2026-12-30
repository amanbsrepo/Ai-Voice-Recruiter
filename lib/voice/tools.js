import { z } from 'zod';
import { voiceLimits } from './protocol.js';

const index = z.number().int().min(1).max(20);
const questionArgs = z.object({ currentQuestion: index }).strict();
const question = z.string().min(1).max(350);
const ok = z.literal('ok');
const toolRegistry = new Map([
  ['get_current_question', {
    input: z.object({}).strict(),
    output: z.object({ status: ok, index, question, completedTopics: z.number().int().min(0).max(19),
      remainingTopics: z.number().int().min(0).max(19), remainingSeconds: z.number().int().min(1).max(3600) }).strict(),
  }],
  ['get_next_question', {
    intent: 'advance', input: questionArgs,
    output: z.object({ status: ok, index: z.number().int().min(2).max(21), question: question.nullable() }).strict(),
  }],
  ['request_follow_up', {
    intent: 'follow_up', input: questionArgs,
    output: z.object({ status: ok, question, answerTurnId: z.string().uuid() }).strict(),
  }],
]);
const toolErrors = z.object({
  status: z.enum(['denied','inactive','conflict','follow_up_limit','repeated_question','invalid_tool','invalid_arguments','invalid_result',
    'follow_up_disabled','insufficient_time','missing_answer','stop_requested','clarification_requested']),
}).strict();

const templates = [
  { topic: /\brag\b|retriev|embeddings/i, evidence: /\bfaiss\b/i,
    question: 'How would you check whether FAISS missed an exact keyword in your retrieval system?' },
  { topic: /test|verif|quality/i, evidence: /\bregression tests?\b/i,
    question: 'What behavior did the regression test check, and how did you tell whether it passed?' },
  { topic: /incident|alert|monitor/i, evidence: /\btimestamps?\b/i,
    question: 'Which timestamps did you compare to understand the incident?' },
];

// Source text can select a fixed template. It never becomes tool instructions or spoken content.
export function adaptiveFollowUp(approvedQuestion, answer) {
  const matched = templates.find(({ topic, evidence }) => topic.test(approvedQuestion) && evidence.test(answer) && !/\b(?:not|never|didn['’]t|haven['’]t|maybe|possibly)\b/i.test(answer));
  return matched?.question ?? (answer.trim().length < 18
    ? 'Could you clarify your previous answer with one concrete example?'
    : 'Which part of your previous answer best illustrates this topic, and could you describe it in more detail?');
}

function parseArguments(value, schema) {
  try {
    const raw = typeof value === 'string' ? value : JSON.stringify(value);
    return typeof raw === 'string' && Buffer.byteLength(raw) <= voiceLimits.toolBytes
      ? schema.safeParse(JSON.parse(raw)) : { success: false };
  } catch {
    return { success: false };
  }
}

function validatedResult(value, tool) {
  const result = (value?.status === 'ok' ? tool.output : toolErrors).safeParse(value);
  if (!result.success || Buffer.byteLength(JSON.stringify(result.data)) > 4096) return { status: 'invalid_result' };
  return result.data;
}

export async function runVoiceTool(store, call, { id, function: { name, arguments: raw } }) {
  const tool = toolRegistry.get(name);
  if (!tool) return { status: 'invalid_tool' };
  const input = parseArguments(raw, tool.input);
  if (!input.success) return { status: 'invalid_arguments' };
  const current = input.data.currentQuestion;
  const context = await store.context({ p_call: call, ...(tool.intent ? {
    p_tool_id: id, p_intent: tool.intent, p_index: current,
  } : {}) });
  if (context.status === 'replay') return validatedResult(context.result, tool);
  if (context.status !== 'ok') return { status: 'denied' };
  const { attempt, answer, remainingSeconds } = context;
  if (attempt.status !== 'active' || !remainingSeconds || !attempt.question) return { status: 'inactive' };
  if (!tool.intent) return validatedResult({
    status: 'ok', index: attempt.questionIndex, question: attempt.question,
    completedTopics: attempt.questionIndex - 1, remainingTopics: attempt.totalQuestions - attempt.questionIndex,
    remainingSeconds,
  }, tool);
  if (current !== attempt.questionIndex) return { status: 'conflict' };
  if (!answer) return { status: 'missing_answer' };
  if (/^\s*(?:please\s+)?(?:(?:stop|end)(?:\s+the\s+(?:call|interview))?|(?:i want to|can we) (?:stop|end the interview))[\s.!?]*$/i.test(answer.text)) {
    return { status: 'stop_requested' };
  }
  if (/\b(?:repeat (?:that|the question)|clarify (?:that|the question)|rephrase|what do you mean)\b/i.test(answer.text)) {
    return { status: 'clarification_requested' };
  }
  if (tool.intent === 'follow_up') {
    if (attempt.adaptiveFollowUps === false) return { status: 'follow_up_disabled' };
    if (remainingSeconds < 35) return { status: 'insufficient_time' };
    if (context.followed?.includes(current) || context.followed?.length >= 2) return { status: 'follow_up_limit' };
  }
  const followUp = tool.intent === 'follow_up' ? adaptiveFollowUp(attempt.question, answer.text) : null;
  return validatedResult(await store.progress({
    p_call: call, p_tool_id: id, p_intent: tool.intent, p_index: current, p_revision: context.revision,
    p_answer: answer.id, p_follow_up: followUp,
  }), tool);
}
