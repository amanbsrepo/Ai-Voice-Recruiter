import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { createClient } from '@supabase/supabase-js';
import { createMockVoice } from '../lib/mockVoice.js';
import { createVoiceSession } from '../lib/voiceSession.js';
import { observeInterview } from '../lib/agents/observations.js';
import { finalizeVoiceAttempt, makeVoiceStore } from '../lib/voice/service.js';

function loopback(value) {
  const url = new URL(value);
  assert.ok(url.protocol === 'http:' && url.hostname === '127.0.0.1' && url.port && !url.username && !url.password);
  return url.origin;
}

const app = loopback(process.env.PHASE1B_APP_URL);
const supabase = loopback(process.env.PHASE1B_SUPABASE_URL);
assert.equal(loopback(process.env.NEXT_PUBLIC_SUPABASE_URL), supabase);
assert.ok(process.env.PHASE1B_SUPABASE_ANON_KEY);
assert.ok(/^[a-f0-9]{64}$/.test(process.env.VOICE_PHASE5_PROVIDER_TOKEN));
const client = () => createClient(supabase, process.env.PHASE1B_SUPABASE_ANON_KEY, {
  auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
});
const store = makeVoiceStore();
const providerToken = process.env.VOICE_PHASE5_PROVIDER_TOKEN;
const samples = [];
const baselineLatency = [];
const fixtures = [
  { name: 'testing', questions: ['How did you verify that your change worked?', 'What timestamps matter during an incident?', 'Explain your RAG project.'],
    expected: [/regression test/i, /timestamps/i], duplicates: true,
    answers: ['I wrote a regression test', 'I compared timestamps in the staging audit log', 'I used FAISS and semantic embeddings'] },
  { name: 'retrieval', questions: ['Explain the architecture of your RAG project.', 'What would you document for a reviewer?'],
    expected: [/FAISS.*exact keyword/i, /previous answer/i],
    answers: ['I used FAISS and semantic embeddings', 'In a training project, I documented the steps'] },
  { name: 'missing', questions: ['How did you verify that your change worked?'], expected: [] },
  { name: 'interrupted', questions: ['How did you verify that your change worked?'], expected: [] },
];

async function openRecruiter() {
  const db = client();
  const { data, error } = await db.auth.signUp({
    email: 'phase5-' + randomUUID() + '@example.test', password: 'Synthetic!' + randomUUID(),
  });
  assert.ok(!error && data.session, 'Synthetic local Auth signup failed.');
  return { db, token: data.session.access_token };
}

async function request(path, wanted, { token, cookie, body, method = body === undefined ? 'GET' : 'POST', origin = app } = {}) {
  const headers = {};
  if (token) headers.Authorization = 'Bearer ' + token;
  if (cookie) headers.Cookie = cookie;
  if (body !== undefined) { headers['Content-Type'] = 'application/json'; headers.Origin = origin; }
  const response = await fetch(app + path, { method, headers, signal: AbortSignal.timeout(55_000),
    ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  assert.equal(response.status, wanted, method + ' ' + path);
  return response;
}

const sendVoice = async (message, wanted = 200, token = providerToken) => {
  const start = performance.now();
  const response = await request('/api/voice/vapi', wanted, { token, body: { message } });
  const result = await response.json();
  samples.push(performance.now() - start);
  return result;
};
const sendTool = async (call, name, id, args = {}) => {
  const reply = await sendVoice({ type: 'tool-calls', call: { id: call }, toolCallList: [
    { id, type: 'function', function: { name, arguments: args } },
  ] });
  assert.equal(reply.results[0].toolCallId, id);
  return JSON.parse(reply.results[0].result);
};

const a = await openRecruiter();
const b = await openRecruiter();
const base = '/api/recruiter/interviews';

async function issue(path) {
  const issued = await request(path + '/invitations', 201, { method: 'POST', token: a.token });
  return (await issued.json()).invitation;
}

async function candidate(basePath, invite) {
  const response = await request(basePath, 200, { body: { token: invite.token } });
  const cookie = response.headers.get('set-cookie')?.split(';')[0];
  assert.ok(cookie?.startsWith('candidate_invitation_session='));
  const endpoint = basePath + '/attempt';
  const session = cookie.slice(cookie.indexOf('=') + 1);
  return {
    cookie, session,
    async read() { return (await request(endpoint, 200, { cookie })).json(); },
    async action(action, extra) { return (await request(endpoint, 200, { cookie, body: { action, ...extra } })).json(); },
  };
}

async function baseline(fixture) {
  const completed = [];
  let clientVoice;
  const mock = createMockVoice();
  if (fixture.name === 'missing' || fixture.name === 'interrupted') {
    clientVoice = new EventEmitter();
    clientVoice.start = async () => clientVoice.emit('call-start');
    clientVoice.stop = async () => clientVoice.emit('call-end');
  } else {
    clientVoice = mock;
  }
  const started = performance.now();
  const voice = createVoiceSession(clientVoice, {
    onState() {}, onComplete(value) {
      completed.push(value);
      baselineLatency.push(performance.now() - started);
    }, finalTimeout: 0,
  });
  await voice.start({});
  if (fixture.name === 'interrupted') clientVoice.emit('error', { type: 'connection' });
  voice.stop();
  voice.stop();
  await new Promise((resolve) => setTimeout(resolve, 12));
  voice.dispose();
  const turns = completed[0]?.turns ?? [];
  const observation = turns.some(({ role }) => role === 'user')
    ? await observeInterview(turns, { scope: { kind: 'offline' } }) : null;
  return {
    completed: observation?.status === 'completed' ? 1 : 0,
    duplicateReports: Math.max(0, completed.length - 1), turns: turns.length,
    covered: turns.filter(({ role, text }) => role === 'assistant' && fixture.questions.includes(text)).length,
    expectedFollowUps: 0, matchedFollowUps: 0,
    questionsEmitted: turns.filter(({ role }) => role === 'assistant').length, duplicateQuestions: 0, recovered: 0,
    dispatches: observation?.diagnostics.dispatchCount ?? 0,
  };
}

const providerMessage = { type: 'status-update', status: 'in-progress', call: { id: randomUUID() } };
await sendVoice(providerMessage, 401, null);
await sendVoice(providerMessage, 401, '0'.repeat(64));
await sendVoice(providerMessage, 404);
await sendVoice({ ...providerMessage, type: 'unrecognized' }, 400);
await request('/api/voice/vapi', 413, { token: providerToken, body: { padding: 'x'.repeat(193_000) } });
await request('/api/ai-feedback', 403, { body: { turns: [{ role: 'user', text: 'Synthetic but browser supplied.' }] } });

const comparison = [];
const outcomes = [];
for (const fixture of fixtures) {
  const interview = randomUUID();
  const recruiterPath = `${base}/${interview}`;
  const joinPath = '/api/interview/' + interview;
  await request(base, 201, { token: a.token, body: {
    interviewId: interview, jobPosition: 'Synthetic Interview', jobDescription: 'Verify the synthetic voice interview workflow.',
    duration: '5 Min', type: ['Technical'], questionList: [
      ...fixture.questions.map((question) => ({ type: 'Technical', question })),
      ...(fixture.duplicates ? [{ type: 'Technical', question: fixture.questions[0].toLowerCase() + '!' }] : []),
    ],
  } });
  const invite = await issue(recruiterPath);
  const session = await candidate(joinPath, invite);
  assert.equal((await session.read()).status, 'none');
  await request(joinPath + '/attempt', 404);
  await request(joinPath + '/attempt', 403, { cookie: session.cookie, origin: 'https://example.test', body: { action: 'create', consent: true } });
  await request(joinPath + '/attempt', 400, { cookie: session.cookie, body: { action: 'create', consent: false } });
  const created = await Promise.all([session.action('create', { consent: true }), session.action('create', { consent: true })]);
  assert.equal(created[0].attempt.id, created[1].attempt.id);
  assert.equal(created[0].attempt.status, 'created');
  assert.equal(created[0].attempt.totalQuestions, fixture.questions.length);
  const ctx = () => store.context({ p_interview: interview, p_session: session.session });
  const { call } = await ctx();
  const started = await session.action('start');
  assert.equal(started.attempt.status, 'active');
  const counts = { completed: 0, duplicateReports: 0, turns: 0, covered: 0,
    expectedFollowUps: fixture.expected.length, matchedFollowUps: 0, questionsEmitted: 0, duplicateQuestions: 0, recovered: 0, dispatches: 0,
    expectedCanonicalTurns: 0, matchingCanonicalTurns: 0, correctSpeakers: 0, verifiedPublishedCitation: 0 };

  if (fixture.expected.length) {
    const asked = new Set();
    const foreign = await candidate(joinPath, await issue(recruiterPath));
    assert.equal((await foreign.read()).status, 'none');
    await request(joinPath + '/attempt', 404, { cookie: foreign.cookie, body: { action: 'start' } });
    const crossRecruiter = await b.db.from('voice_attempts').select('id').eq('interview_id', interview);
    assert.ok(!crossRecruiter.error && crossRecruiter.data.length === 0);
    const owner = await a.db.from('voice_attempts').select('id,status').eq('interview_id', interview);
    assert.ok(!owner.error && owner.data.length === 1);
    const privateColumns = await a.db.from('voice_attempts').select('provider_call_id').eq('interview_id', interview);
    assert.ok(privateColumns.error, 'Provider call ID unexpectedly accessible.');
    assert.equal((await sendTool(call, 'get_next_question', 'premature', { currentQuestion: 1 })).status, 'missing_answer');
    assert.equal((await sendTool(call, 'get_current_question', 'spoof-scope', { recruiterId: 'external' })).status, 'invalid_arguments');
    assert.equal((await sendTool(call, 'unrecognized_tool', 'unknown-operation')).status, 'invalid_tool');
    outcomes.push('missing_answer', 'invalid_arguments', 'invalid_tool');
    for (const [i, approved] of fixture.questions.entries()) {
      const index = i + 1;
      const current = await sendTool(call, 'get_current_question', 'current-' + index);
      outcomes.push(current.status);
      assert.equal(current.question, approved);
      assert.equal(current.remainingTopics, fixture.questions.length - index);
      if (asked.has(current.question)) counts.duplicateQuestions++;
      asked.add(current.question);
      counts.questionsEmitted++;
      const answered = await session.action('answer', { question: index });
      assert.equal(answered.attempt.answered, true);
      outcomes.push(answered.actionStatus);
      if (fixture.expected[i]) {
        assert.match(answered.attempt.followUp, fixture.expected[i]);
        if (asked.has(answered.attempt.followUp)) counts.duplicateQuestions++;
        asked.add(answered.attempt.followUp);
        counts.questionsEmitted++;
        counts.matchedFollowUps++;
        assert.equal((await sendTool(call, 'request_follow_up', 'other-follow-up-' + index, { currentQuestion: index })).status, 'follow_up_limit');
        outcomes.push('follow_up_limit');
      } else {
        assert.equal(answered.actionStatus, 'follow_up_limit');
        assert.equal(answered.attempt.followUp, null);
      }
      const reentry = await session.read();
      assert.equal(reentry.attempt.question, approved);
      assert.equal(reentry.attempt.answered, true);
      counts.recovered++;
      const next = await sendTool(call, 'get_next_question', 'advance-' + index, { currentQuestion: index });
      assert.equal(next.status, 'ok');
      assert.deepEqual(await sendTool(call, 'get_next_question', 'advance-' + index, { currentQuestion: index }), next);
      assert.equal((await sendTool(call, 'get_next_question', 'advance-' + index, { currentQuestion: index + 1 })).status, 'conflict');
      outcomes.push('ok', 'ok', 'conflict');
    }
    const snapshot = await store.finish({ p_call: call, p_action: 'snapshot' });
    counts.turns = snapshot.turns.length;
    assert.equal(counts.turns, fixture.questions.length * 2 + fixture.expected.length);
    assert.deepEqual(snapshot.turns.map(({ ms }) => ms), snapshot.turns.map(({ ms }) => ms).sort((x, y) => x - y));
    assert.equal(new Set(snapshot.turns.map((turn) => JSON.stringify(turn))).size, counts.turns);
    counts.covered = (await session.read()).attempt.questionIndex - 1;

    const end = { type: 'status-update', status: 'ended', call: { id: call } };
    if (fixture.name === 'retrieval') assert.equal((await sendVoice(end)).status, 'accepted');
    const artifact = { messages: snapshot.turns.map(({ role, text, ms }) => ({ role, message: text, time: ms })) };
    const report = { type: 'end-of-call-report', call: { id: call }, artifact,
      timestamp: Math.max(Date.now(), ...artifact.messages.map(({ time }) => time)) };
    assert.equal((await sendVoice(report)).status, 'accepted');
    assert.equal((await sendVoice(report)).status, 'ignored');
    assert.equal((await sendVoice(end)).status, 'ignored');
    assert.equal((await session.read()).attempt.status, 'awaiting_finalization');
    const claimed = await store.finish({ p_call: call, p_action: 'claim' });
    assert.equal(claimed.status, 'ok');
    const referenceTurns = fixture.questions.flatMap((question,index) => [
      ['assistant',question], ['user',fixture.answers[index]],
      ...(fixture.expected[index] ? [['assistant',fixture.expected[index]]] : []),
    ]);
    counts.expectedCanonicalTurns = referenceTurns.length;
    counts.correctSpeakers = referenceTurns.filter(([role],index) => claimed.turns[index]?.role === role).length;
    counts.matchingCanonicalTurns = referenceTurns.filter(([role, reference],index) => {
      const turn = claimed.turns[index];
      return turn?.role === role && (reference instanceof RegExp ? reference.test(turn.text) : turn.text.startsWith(reference));
    }).length;
    assert.equal(claimed.turns.length, referenceTurns.length);
    assert.equal(counts.correctSpeakers,referenceTurns.length);
    assert.equal(counts.matchingCanonicalTurns,referenceTurns.length);
    assert.equal((await store.finish({ p_call: call,p_action:'release',p_claim:claimed.claim })).status, 'retry');
    const finalized = await Promise.all([finalizeVoiceAttempt(store, call), finalizeVoiceAttempt(store, call)]);
    assert.ok(finalized.some(({ status }) => status === 'completed'));
    counts.dispatches = finalized.reduce((sum, result) => sum + result.modelDispatches, 0);
    assert.equal((await session.action('finish')).attempt.status, 'completed');
    assert.equal((await session.read()).attempt.status, 'completed');
    await request(recruiterPath, 404, { token: b.token });
    const owned = (await (await request(recruiterPath, 200, { token: a.token })).json()).interview;
    const reports = owned.interview_results;
    counts.completed = reports.length ? 1 : 0;
    counts.duplicateReports = Math.max(0, reports.length - 1);
    assert.equal(counts.dispatches, 1);
    assert.equal(reports.length, 1);
    const [observation] = reports[0].conversation_transcript.observations;
    assert.equal(claimed.turns[observation.turn - 1].role, 'user');
    assert.equal(claimed.turns[observation.turn - 1].id, observation.turnId);
    assert.ok(claimed.turns[observation.turn - 1].text.includes(observation.quote));
    counts.verifiedPublishedCitation++;
  } else if (fixture.name === 'missing') {
    await sendVoice({ type: 'status-update', status: 'ended', call: { id: call } });
    assert.equal((await session.read()).attempt.status, 'awaiting_finalization');
    await sendVoice({ type: 'end-of-call-report', call: { id: call } });
    assert.equal((await session.read()).attempt.status, 'incomplete');
    assert.equal((await session.action('finish')).attempt.status, 'incomplete');
  } else {
    assert.equal((await session.action('interrupt')).attempt.status, 'interrupted');
    assert.equal((await session.action('start')).attempt.status, 'interrupted');
    assert.equal((await session.read()).attempt.status, 'interrupted');
    counts.recovered++;
  }

  await request(recruiterPath + '/invitations', 200, { token: a.token, method: 'DELETE', body: { id: invite.id } });
  await request(joinPath + '/attempt', 404, { cookie: session.cookie });
  await sendVoice({ type: 'status-update', status: 'ended', call: { id: call } }, 404);
  await request(recruiterPath, 200, { token: a.token, method: 'DELETE' });
  comparison.push({ name: fixture.name, phase4: await baseline(fixture), phase5: counts });
}

const latency = samples.sort((left, right) => left - right);
const percentile = (values, quantile) => Math.round(values[Math.ceil(values.length * quantile) - 1] * 100) / 100;
const measurement = {
  comparison,
  toolOutcomes: Object.fromEntries([...new Set(outcomes)].map((outcome) => [outcome, outcomes.filter((item) => item === outcome).length])),
  baselineMockTerminalMs: baselineLatency.map((value) => Math.round(value * 100) / 100),
  callbackHttpMs: { samples: latency.length, p50: percentile(latency, 0.5), p95: percentile(latency, 0.95) },
};
if (process.env.VOICE_PHASE8_MACHINE === 'true') console.log('PHASE8_VOICE ' + JSON.stringify(measurement));
else console.log(JSON.stringify(measurement,null,2));
console.log('Phase 5 isolated Supabase invitation, callback, replay, transcript, and observation checks passed.');
