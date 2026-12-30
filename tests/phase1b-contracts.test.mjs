import assert from 'node:assert/strict';
import test from 'node:test';
import { publicationSchema } from '../lib/recruiterRecords.js';

const publication = {
  interviewId: '20000000-0000-4000-8000-000000000001',
  jobPosition: 'Synthetic engineer',
  jobDescription: 'Build a synthetic candidate workflow.',
  type: ['Technical'],
  duration: '15 Min',
  questionList: [{ question: 'What did you verify?', type: 'Technical' }],
};

test('publication accepts a reviewed plan and excludes caller identity or privileged data', () => {
  assert.equal(publicationSchema.safeParse(publication).success, true);
  for (const field of ['owner_id', 'userEmail', 'resume', 'isSecondRound']) {
    assert.equal(publicationSchema.safeParse({ ...publication, [field]: 'synthetic' }).success, false);
  }
  assert.equal(publicationSchema.safeParse({
    ...publication, questionList: [{ question: 'Outside the selected type?', type: 'Leadership' }],
  }).success, false);
});
