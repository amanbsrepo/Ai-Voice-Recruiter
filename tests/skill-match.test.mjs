import assert from 'node:assert/strict';
import test from 'node:test';
import { matchResume } from '../lib/skillMatch.js';

const match = (jobDescription, resumeText) => matchResume({ jobDescription, resumeText });

test('counts job skills found in and missing from the resume', () => {
  assert.deepEqual(match('Need Python, Docker, RAG and AWS Bedrock.', 'Python developer. Built a RAG app.'),
    { score: 50, matched: ['Python', 'RAG'], missing: ['AWS Bedrock', 'Docker'] });
  assert.equal(match('Python and SQL', 'Python, SQL').score, 100);
  assert.equal(match('Python and SQL', 'Gardening').score, 0);
});

test('accepts other wordings and specific tools for a broader skill', () => {
  assert.deepEqual(match('Large language models, vector databases, intelligent agents, CI/CD, version control',
    'Used Gemini, FAISS, LangGraph, GitHub Actions and GitHub.').missing, []);
  assert.deepEqual(match('FAISS', 'Vector databases').missing, ['FAISS']);
});

test('does not count similar words or denied skills', () => {
  assert.deepEqual(match('Java, React, Excel, SQL', 'JavaScript expert who can react fast and excel. NoSQL.').matched, []);
  assert.deepEqual(match('Kubernetes and Docker', 'No experience with Kubernetes. Interested in Docker.').matched, []);
  assert.deepEqual(match('Docker', 'Interested in Docker.\nDeployed an API with Docker.').matched, ['Docker']);
});

test('gives no score when the job names no known skill', () => {
  assert.deepEqual(match('A friendly person for our office.', 'Python'), { score: null, matched: [], missing: [] });
});
