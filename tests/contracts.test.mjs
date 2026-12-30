import test from 'node:test';
import assert from 'node:assert/strict';
import { apiError, readJSON, requireRecruiterSession } from '../lib/api.js';
import { AIError, askAIForJSON, parseJSON } from '../lib/ai.js';
import { analyzeResume, generateQuestions, draftObservations } from '../lib/aiTasks.js';
import {
  questionRequestSchema, questionsSchema, validateObservations, resumeEvidenceSchema, offlineEmailSchema,
} from '../lib/contracts.js';
import { candidateInterview, completedDate, displayFeedback, parseInterviewTypes, parseQuestionList } from '../lib/interviews.js';
import { candidateCSV } from '../lib/exportToCSV.js';
import { demoConversation, demoObservation, demoQuestions, demoInterview, publicDemoEnabled } from '../lib/offline.js';
import { simulateEmail } from '../lib/emailService.js';

const request = {
  jobPosition: 'Demo Engineer',
  jobDescription: 'Write regression tests for the synthetic application.',
  duration: '15 Min',
  type: ['Technical'],
};

const options = {
  instructions: 'Trusted interviewer instructions.',
  input: request,
  schema: questionsSchema,
};
const response = (content) => ({ choices: [{ message: { content } }] });
const example = { interviewQuestions: [demoQuestions[0]] };

test('strict question requests reject ownership fields, invalid types and oversized text', () => {
  assert.equal(questionRequestSchema.safeParse(request).success, true);
  assert.equal(questionRequestSchema.safeParse({ ...request, recruiterEmail: 'caller@example.test' }).success, false);
  assert.equal(questionRequestSchema.safeParse({ ...request, duration: 'forever' }).success, false);
  assert.equal(questionRequestSchema.safeParse({ ...request, jobDescription: 'x'.repeat(6001) }).success, false);
});

test('request decoder rejects malformed JSON and counts actual bytes without a length header', async () => {
  const json = (body) => new Request('http://localhost/', { method: 'POST', body });
  assert.deepEqual(await readJSON(json(JSON.stringify(request)), questionRequestSchema), request);
  await assert.rejects(readJSON(json('{invalid'), questionRequestSchema), { status: 400 });
  await assert.rejects(readJSON(json('123456'), questionRequestSchema, 5), { status: 413 });
});

test('provider separates instructions and source data, forwards a bounded timeout and retries invalid output', async () => {
  let attempts = 0;
  const client = { chat: { completions: { async create(payload, transport) {
    assert.equal(payload.messages[0].role, 'system');
    assert.equal(payload.messages[1].role, 'user');
    assert.deepEqual(JSON.parse(payload.messages[1].content), request);
    assert.equal(payload.max_tokens, 1400);
    assert.equal(transport.timeout, 2000);
    assert.equal(transport.maxRetries, 0);
    assert.ok(transport.signal instanceof AbortSignal && !transport.signal.aborted);
    assert.equal(payload.reasoning, undefined);
    attempts++;
    return response(attempts === 1 ? '{broken' : JSON.stringify(example));
  } } } };
  const result = await askAIForJSON(options, { client, env: { OPENROUTER_TIMEOUT_MS: '2000' }, delay: async () => {} });
  assert.equal(attempts, 2);
  assert.deepEqual(result, example);
});

test('provider rejects prose, trailing malformed JSON, oversized output and unrecognized shapes', async () => {
  assert.equal(parseJSON('prefix {"value": 1}'), null);
  assert.equal(parseJSON('{"value": 1,}'), null);
  assert.equal(parseJSON(JSON.stringify({ value: 'x'.repeat(21_000) })), null);
  assert.deepEqual(parseJSON('```json\n{"value":1}\n```'), { value: 1 });
  const client = { chat: { completions: { create: async () => response('{"interviewQuestions":[{}]}') } } };
  await assert.rejects(askAIForJSON(options, { client, env: {}, delay: async () => {} }), { code: 'invalid_output' });
});

test('provider timeouts retry once and downstream errors never expose raw provider details', async () => {
  let attempts = 0;
  const privateMessage = 'synthetic-provider-private-detail';
  const client = { chat: { completions: { async create() {
    attempts++;
    throw Object.assign(new Error(privateMessage), { name: 'APIConnectionTimeoutError' });
  } } } };
  await assert.rejects(askAIForJSON(options, { client, env: {}, delay: async () => {} }), { code: 'provider' });
  assert.equal(attempts, 2);
  client.chat.completions.create = async () => {
    attempts++;
    throw Object.assign(new Error(privateMessage), { status: 429 });
  };
  await assert.rejects(askAIForJSON(options, { client, env: {}, delay: async () => {} }), { code: 'provider' });
  assert.equal(attempts, 3);
  assert.equal((await apiError(new Error(privateMessage)).text()).includes(privateMessage), false);
  assert.equal(apiError(new AIError('provider')).status, 502);
});

test('offline generation never calls a provider and uses the selected question type', async () => {
  const run = async () => { assert.fail('Provider should not run in offline mode'); };
  const { interviewQuestions } = await generateQuestions(request, { offline: true, run });
  assert.ok(interviewQuestions.length);
  assert.ok(interviewQuestions.every(({ type }) => type === 'Technical'));
  const analysis = await analyzeResume({ resumeText: 'Synthetic resume material.' }, { offline: true, run });
  assert.equal(resumeEvidenceSchema.safeParse({ ...analysis, matchScore: 90 }).success, false);
  const feedback = await draftObservations(demoConversation, { offline: true, run });
  assert.equal(validateObservations(feedback, demoConversation)?.observations[0].turn, 2);
});

test('review supports current observations and legacy summaries without passing through hiring metadata', () => {
  assert.equal(displayFeedback(demoObservation).observations[0].turn, 2);
  const result = displayFeedback({ feedback: { summery: ['Synthetic legacy summary'], Recommendation: 'Yes', rating: { skill: 8 } } });
  assert.deepEqual(result, { summary: 'This legacy report has no verified candidate excerpts.', observations: [], followUps: [] });
  assert.equal(validateObservations({ ...demoObservation, recommendation: 'Yes' }, demoConversation), null);
  const [observation] = demoObservation.observations;
  assert.equal(validateObservations({ ...demoObservation, observations: [{ ...observation, turn: 1 }] }, demoConversation), null);
  assert.equal(validateObservations({ ...demoObservation, observations: [{ ...observation, quote: 'Fabricated evidence' }] }, demoConversation), null);
});

test('legacy types, question lists and timestamps remain readable', () => {
  for (const value of [['Technical'], '["Technical"]', '"Technical"', 'Technical']) {
    assert.deepEqual(parseInterviewTypes(value), ['Technical']);
  }
  assert.deepEqual(parseQuestionList('{"interviewQuestions":[{"Interviewquestion":"Legacy question"}]}')[0].question, 'Legacy question');
  assert.equal(completedDate({ completed_at: '2026-01-02', created_at: '2026-01-01' }), '2026-01-02');
});

test('candidate responses redact private metadata and expire deterministically', () => {
  const row = { ...demoInterview(), candidateEmail: 'private@example.test', resumeText: 'synthetic private text' };
  const publicData = candidateInterview(row, Date.parse(row.created_at));
  assert.deepEqual(Object.keys(publicData).sort(), ['duration', 'interview_id', 'jobPosition', 'questionList']);
  assert.equal(candidateInterview(row, Date.parse(row.created_at) + 30 * 86_400_000), null);
  const csv = candidateCSV([{ fullname: '=sample', email: 'private@example.test', conversation_transcript: 'private text' }]);
  assert.match(csv, /'=sample/);
  assert.doesNotMatch(csv, /private/);
});

test('anonymous provider actions fail before Supabase and only synthetic mail is simulated', async () => {
  await assert.rejects(requireRecruiterSession(new Request('http://localhost/')), { status: 401 });
  assert.equal(offlineEmailSchema.safeParse({ to: 'someone@example.org', subject: 'Test', body: 'Test' }).success, false);
  assert.deepEqual(simulateEmail({ to: 'someone@example.test', subject: 'Test', body: 'Test' }), {
    status: 'simulated', delivered: false,
  });
});

test('the public demo stays off when a real database is configured', () => {
  assert.equal(publicDemoEnabled('true', undefined), true);
  assert.equal(publicDemoEnabled('true', 'https://example.supabase.co'), false);
  assert.equal(publicDemoEnabled(undefined, undefined), false);
});
