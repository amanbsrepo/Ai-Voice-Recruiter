import test from 'node:test';
import assert from 'node:assert/strict';
import { answerLimit, answerProblem, appendSpeech, interviewTurns } from '../lib/demoInterview.js';
import { approvedRecruiter } from '../lib/api.js';
import { demoRequest } from '../lib/offline.js';
import { observeInterview } from '../lib/agents/observations.js';

const questions = [{ question: 'How do you split documents?' }, { question: 'How do you test answers?' }, { question: 'Anything else?' }];

test('a demo report quotes each answer the visitor gave and leaves out skipped questions', async () => {
  const long = 'I keep a golden set of questions. ' + 'Then I compare every claim with its source text. '.repeat(12);
  const turns = interviewTurns(questions, ['  I split them into overlapping chunks.  ', '', long]);
  assert.deepEqual(turns.map(({ role }) => role), ['assistant', 'user', 'assistant', 'user']);
  const report = await observeInterview(turns, { scope: { kind: 'offline' } });
  assert.equal(report.status, 'completed');
  assert.deepEqual(report.value.observations.map(({ turn, quote }) => [turn, quote]), [
    [2, 'I split them into overlapping chunks.'], [4, 'I keep a golden set of questions.'],
  ]);
  assert.deepEqual(interviewTurns(questions, []), []);
});

test('answers the report cannot quote are caught before saving', () => {
  assert.match(answerProblem('Yes'), /little more/);
  assert.match(answerProblem('word '.repeat(90)), /shorter sentences/);
  assert.equal(answerProblem('I read the logs first.'), '');
  assert.equal(answerProblem('I read the logs first. ' + 'word '.repeat(90)), '');
});

test('spoken phrases become sentences within the answer limit', () => {
  assert.equal(appendSpeech('', ' i read the logs ', 1000), 'I read the logs.');
  assert.equal(appendSpeech('I read the logs.', 'then I checked the port', 1000), 'I read the logs. Then I checked the port.');
  assert.equal(appendSpeech('Done.', '  ', 1000), 'Done.');
  assert.equal(appendSpeech('a'.repeat(450), 'more', 450).length, 450);
  assert.equal(answerLimit(2), 1000);
  assert.ok(20 * (answerLimit(20) + 350) <= 16_000);
});

test('a demo cookie works only where the demo is on, and never beside a sign-in token', () => {
  const visit = (headers) => new Request('http://localhost/', { headers });
  assert.equal(demoRequest(visit({ cookie: 'theme=dark; demo_session=1' }), true), true);
  assert.equal(demoRequest(visit({ cookie: 'demo_session=1' }), false), false);
  assert.equal(demoRequest(visit({ cookie: 'demo_session=1', authorization: 'Bearer token' }), true), false);
  for (const cookie of ['', 'demo_session=0', 'demo_session=10', 'x_demo_session=1']) {
    assert.equal(demoRequest(visit({ cookie }), true), false);
  }
});

test('sign-in can be limited to approved emails', () => {
  assert.equal(approvedRecruiter('Any@example.test', ''), true);
  assert.equal(approvedRecruiter('Owner@example.test', ' owner@example.test, second@example.test '), true);
  assert.equal(approvedRecruiter('other@example.test', 'owner@example.test'), false);
});
