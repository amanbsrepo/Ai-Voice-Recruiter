import assert from 'node:assert/strict';
import { reviewResume } from '../lib/agents/preparation.js';
import { demoConversation, demoInterviewId } from '../lib/offline.js';

const base = new URL(process.argv[2] || 'http://127.0.0.1:3000');
assert.equal(base.protocol, 'http:');
assert.equal(base.hostname, '127.0.0.1', 'Smoke tests use only the loopback address.');
assert.equal(base.username, '');
assert.equal(base.password, '');
const liveGuards = process.argv.includes('--production-guards');

let visitor = {};
async function request(path, status, options) {
  const response = await fetch(new URL(path, base), { ...options, headers: { ...options?.headers, ...visitor }, redirect: 'manual', signal: AbortSignal.timeout(20_000) });
  assert.equal(response.status, status, path);
  return response;
}

function post(payload) {
  return { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) };
}

for (const path of ['/auth', '/privacy', `/interview/${demoInterviewId}`]) await request(path, 200);
async function opensSignIn() {
  const home = await request('/', 307);
  assert.equal(new URL(home.headers.get('location'), base).pathname, '/auth');
}
await opensSignIn();
const dashboard = await request('/dashboard', liveGuards ? 307 : 200);
if (liveGuards) assert.equal(new URL(dashboard.headers.get('location'), base).pathname, '/auth');
await request('/api/create-second-round-interview', 403, post({ recruiterEmail: 'other@example.test' }));
await request('/api/interview/invalid', 404);
await request('/api/voice/vapi', 404, post({}));
await request(`/api/interview/${demoInterviewId}/attempt`, 404);
await request(`/api/recruiter/interviews/${demoInterviewId}/reviews`, 404);
await request(`/api/recruiter/interviews/${demoInterviewId}/reviews/${demoInterviewId}`, 404, post({}));

if (liveGuards) {
  const html = await (await request('/auth', 200)).text();
  assert.ok(html.includes('Login with Google'), 'The page offers Google sign-in.');
  assert.ok(html.includes('Sign in as demo recruiter'), 'The page offers the demo.');
  for (const path of ['/api/ai-model', '/api/resume-extract', '/api/resume-match', '/api/recruiter/session']) {
    await request(path, 401, post({}));
  }
  for (const path of ['/api/recruiter/interviews', `/api/recruiter/interviews/${demoInterviewId}`,
    `/api/recruiter/interviews/${demoInterviewId}/invitations`]) await request(path, 401);
  await request(`/api/interview/${demoInterviewId}`, 404);
  await request('/api/ai-feedback', 403, post({ turns: demoConversation }));
  await request('/api/send-email', 403, post({ to: 'sample@example.test', subject: 'Synthetic', body: 'Synthetic' }));

  // Choosing the demo must not open anything that belongs to a signed-in recruiter.
  const demo = { Cookie: 'demo_session=1' };
  visitor = demo;
  await opensSignIn();
  await request('/dashboard', 200);
  await request('/api/recruiter/session', 401, post({}));
  for (const path of ['/api/recruiter/interviews', `/api/recruiter/interviews/${demoInterviewId}`,
    `/api/recruiter/interviews/${demoInterviewId}/invitations`]) await request(path, 401);
  await request('/api/recruiter/interviews', 401, post({}));
  await request(`/api/recruiter/interviews/${demoInterviewId}`, 401, { method: 'DELETE' });
  await request(`/api/interview/${demoInterviewId.replace(/2$/, '3')}`, 404);
  visitor = { ...demo, Authorization: 'Bearer invalid' };
  for (const path of ['/api/ai-model', '/api/resume-extract', '/api/resume-match']) await request(path, 401, post({}));
  await request('/api/ai-feedback', 403, post({ turns: demoConversation }));
  visitor = demo;
  console.log('Production guard checks passed with no provider calls.');
}

{
  const questions = await request('/api/ai-model', 200, post({
    jobPosition: 'Demo Engineer',
    jobDescription: 'This synthetic role prepares automated tests.',
    duration: '15 Min',
    type: ['Technical'],
  }));
  const jobPlan = await questions.json();
  assert.deepEqual(Object.keys(jobPlan), ['interviewQuestions']);
  assert.ok(jobPlan.interviewQuestions.length);
  assert.deepEqual(Object.keys(jobPlan.interviewQuestions[0]).sort(), ['question', 'type']);
  await request('/api/ai-model', 400, post({ jobPosition: 'Demo Engineer' }));

  const resume = 'Synthetic applicant. Wrote regression tests for a sample project and kept a detailed record of the results.';
  const file = new FormData();
  file.append('file', new Blob([resume]), 'resume.txt');
  const extracted = await request('/api/resume-extract', 200, { method: 'POST', body: file });
  assert.equal((await extracted.json()).text, resume);
  const match = await request('/api/resume-match', 200, post({ jobDescription: 'Prepare automated tests with Docker.', resumeText: resume }));
  assert.deepEqual(await match.json(), { score: 50, matched: ['Automated testing'], missing: ['Docker'] });
  const jobDescription = 'Prepare and review automated tests.';
  const { value: reviewed } = await reviewResume({ jobDescription, resumeText: resume }, { scope: { kind: 'offline' } });
  assert.ok(reviewed.evidence.length);
  const [first] = reviewed.evidence;
  const reviewedPlan = {
    jobPosition: 'Demo Engineer',
    jobDescription,
    duration: '15 Min',
    type: ['Technical'],
    resume,
    resumeEvidence: reviewed.evidence,
  };
  const tailored = await request('/api/ai-model', 200, post(reviewedPlan));
  assert.ok((await tailored.json()).interviewQuestions.length);
  const fresh = await request('/api/ai-model', 200, post({
    jobPosition: reviewedPlan.jobPosition, jobDescription: reviewedPlan.jobDescription,
    duration: reviewedPlan.duration, type: reviewedPlan.type, resume,
  }));
  assert.ok((await fresh.json()).interviewQuestions.length);
  await request('/api/ai-model', 400, post({ ...reviewedPlan, plannerMode: 'direct' }));
  await request('/api/ai-model', 400, post({
    ...reviewedPlan, resumeEvidence: [{ ...first, source: { ...first.source, start: first.source.start + 1 } }],
  }));
  await request('/api/resume-match', 400, post({ jobDescription: 'Synthetic role', resumeText: '' }));

  const invite = await request(`/api/interview/${demoInterviewId}`, 200);
  assert.deepEqual(Object.keys(await invite.json()).sort(), ['duration', 'interview_id', 'jobPosition', 'questionList']);
  const report = await request('/api/ai-feedback', 200, post({ turns: demoConversation }));
  assert.equal((await report.json()).observations[0].turn, 2);
  await request('/api/ai-feedback', 400, post({ turns: [] }));

  const email = await request('/api/send-email', 200, post({ to: 'sample@example.test', subject: 'Synthetic', body: 'Synthetic' }));
  assert.deepEqual(await email.json(), { status: 'simulated', delivered: false });
  await request('/api/send-email', 400, post({ to: 'sample@example.org', subject: 'Synthetic', body: 'Synthetic' }));
  console.log('Offline page and API smoke checks passed.');
}
