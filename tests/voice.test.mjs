import { EventEmitter } from 'node:events';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createVoiceSession, savedAssistantCall } from '../lib/voiceSession.js';
import { createMockVoice } from '../lib/mockVoice.js';
import { createOfflineSupabase } from '../services/offlineSupabase.js';
import { demoConversation, demoInterviewId, demoObservation } from '../lib/offline.js';

const wait = (duration = 15) => new Promise((resolve) => setTimeout(resolve, duration));

test('one offline call result despite repeated stop and duplicate end events', async () => {
  const client = createMockVoice();
  const states = [];
  const results = [];
  const session = createVoiceSession(client, {
    onState: (state) => states.push(state), onSpeech() {}, onComplete: (result) => results.push(result), finalTimeout: 0,
  });
  await session.start({});
  session.stop();
  session.stop();
  await wait();
  assert.deepEqual(states, ['connecting', 'active', 'stopping', 'ending', 'complete']);
  assert.equal(results.length, 1);
  assert.deepEqual(results[0].turns, demoConversation);
  session.dispose();
});

test('registers listeners before start, ignores partial turns and captures a late final transcript', async () => {
  const client = new EventEmitter();
  const savedId = 'e4b0df25-9b77-4c3b-8e7c-87b1e4e5c81b';
  const approved = ['What is an alert?', 'How would you verify delivery?'];
  const interview = { name: 'Do not forward this field', questionList: approved.map((question) => ({ question })) };
  const options = savedAssistantCall(savedId, interview);
  assert.throws(() => savedAssistantCall(savedId, { questionList: [] }), { name: 'ZodError' });
  client.start = async (...args) => {
    assert.deepEqual(args, [savedId, { variableValues: { approvedQuestions: JSON.stringify(approved) } }]);
    client.emit('call-start');
  };
  client.stop = async () => client.emit('call-end');
  const results = [];
  const roles = [];
  const session = createVoiceSession(client, {
    onState() {}, onSpeech() {}, onComplete: (result) => results.push(result),
    onTranscript: (role) => roles.push(role), finalTimeout: 10,
  });
  await session.start(...options);
  client.emit('message', { type: 'transcript', transcriptType: 'partial', role: 'user', transcript: 'partial' });
  client.emit('message', { type: 'transcript', transcriptType: 'final', role: 'user', transcript: 'filtered', isFiltered: true });
  client.emit('call-end');
  const finalTurn = { type: 'transcript', transcriptType: 'final', role: 'user', transcript: 'Synthetic final answer.', timestamp: 123 };
  client.emit('message', finalTurn);
  client.emit('message', finalTurn);
  await wait();
  assert.deepEqual(results[0].turns, [{ role: 'user', text: 'Synthetic final answer.' }]);
  assert.deepEqual(roles, ['user']);
  session.dispose();
  assert.equal(client.listenerCount('call-end'), 0);
});

test('times out a failed connection, hides provider details and disposes late events', async () => {
  const client = new EventEmitter();
  client.start = async () => {};
  client.stop = async () => {};
  const states = [];
  const session = createVoiceSession(client, {
    onState: (...args) => states.push(args), onSpeech() {}, onComplete() { assert.fail('Unexpected completion'); },
    startTimeout: 5,
  });
  await session.start({});
  await wait();
  assert.match(states.at(-1)[1], /timed out/);
  session.dispose();
  assert.equal(client.eventNames().length, 0);
});

test('microphone and provider authorization errors hide raw details and do not save feedback', async () => {
  const client = new EventEmitter();
  client.start = async () => { throw Object.assign(new Error('synthetic private info'), { name: 'NotAllowedError' }); };
  client.stop = async () => {};
  const states = [];
  const session = createVoiceSession(client, {
    onState: (...args) => states.push(args), onSpeech() {}, onComplete() { assert.fail('Unexpected completion'); },
  });
  await session.start({});
  assert.match(states.at(-1)[1], /Microphone/);
  assert.doesNotMatch(states.at(-1)[1], /private/);
  session.dispose();
  client.start = async () => client.emit('error', {
    error: { error: { statusCode: 403 }, message: 'synthetic private detail' },
  });
  const denied = createVoiceSession(client, {
    onState: (...args) => states.push(args), onComplete() { assert.fail('Unexpected completion'); },
  });
  await denied.start({});
  assert.match(states.at(-1)[1], /allowed origin/);
  assert.doesNotMatch(states.at(-1)[1], /private/);
  denied.dispose();
  client.start = async () => client.emit('call-start');
  const providerEnded = createVoiceSession(client, {
    onState: (...args) => states.push(args), onComplete() { assert.fail('Unexpected completion'); },
  });
  await providerEnded.start({});
  client.emit('message', {
    type: 'status-update', status: 'ended', endedReason: 'pipeline-error-synthetic-private-provider',
  });
  assert.match(states.at(-1)[1], /provider ended the call/);
  assert.doesNotMatch(states.at(-1)[1], /private/);
  providerEnded.dispose();
});

test('duration requests stop and a missing end event fails visibly without saving', async () => {
  const client = new EventEmitter();
  client.start = async () => client.emit('call-start');
  let stopRequests = 0;
  client.stop = async () => { stopRequests++; };
  const states = [];
  const session = createVoiceSession(client, {
    onState: (...args) => states.push(args), onSpeech() {}, onComplete() { assert.fail('Unexpected completion'); },
    duration: 1, stopTimeout: 3,
  });
  await session.start({});
  await wait(25);
  assert.ok(stopRequests >= 1);
  assert.deepEqual(states.map(([state]) => state), ['connecting', 'active', 'stopping', 'failed']);
  assert.match(states.at(-1)[1], /did not confirm/);
  session.dispose();
});

test('offline storage supports sign-in, publication, scoped report, duplicate result and cascading deletion', async () => {
  const values = new Map();
  const storage = { getItem: (key) => values.get(key), setItem: (key, value) => values.set(key, value), removeItem: (key) => values.delete(key) };
  const db = createOfflineSupabase(() => storage, { id: () => 'local-id' });
  assert.equal((await db.auth.getUser()).data.user, null);
  await db.auth.signInWithOAuth();
  const { data: { user } } = await db.auth.getUser();
  const insert = () => db.from('interview_results').upsert({
    id: 'attempt-1', interview_id: demoInterviewId, conversation_transcript: demoObservation,
  }, { onConflict: 'id', ignoreDuplicates: true });
  await insert();
  await insert();
  const report = await db.from('interviews').select('*, interview_results(id)').eq('userEmail', user.email).eq('interview_id', demoInterviewId).single();
  assert.equal(report.data.interview_results.length, 1);
  await db.from('interviews').delete().eq('interview_id', demoInterviewId);
  assert.deepEqual((await db.from('interview_results').select('*')).data, []);
  await db.auth.signOut();
  assert.equal((await db.auth.getUser()).data.user, null);
});
