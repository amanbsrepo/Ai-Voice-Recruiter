import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';

function loopback(value) {
  const url = new URL(value);
  assert.equal(url.protocol, 'http:');
  assert.equal(url.hostname, '127.0.0.1');
  assert.ok(url.port && !url.username && !url.password);
  return url.origin;
}

const supabaseUrl = loopback(process.env.PHASE1B_SUPABASE_URL);
const app = loopback(process.env.PHASE1B_APP_URL);
const anonKey = process.env.PHASE1B_SUPABASE_ANON_KEY;
assert.ok(anonKey, 'Use only the public key issued by the isolated local stack.');

const client = () => createClient(supabaseUrl, anonKey, {
  auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
});

async function recruit(name) {
  const db = client();
  const { data, error } = await db.auth.signUp({
    email: `phase1b-${randomUUID()}@example.test`,
    password: `Test!${randomUUID()}`,
    options: { data: { name } },
  });
  assert.ok(!error && data.session && data.user, 'Synthetic local Auth signup failed.');
  return { db, token: data.session.access_token, id: data.user.id };
}

async function call(path, expectedStatus, { method = 'GET', body, token, cookie } = {}) {
  const headers = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = `Bearer ${token}`;
  if (cookie) headers.Cookie = cookie;
  const response = await fetch(app + path, {
    method, headers, body: body === undefined ? undefined : JSON.stringify(body),
    redirect: 'manual', signal: AbortSignal.timeout(15_000),
  });
  assert.equal(response.status, expectedStatus, `${method} ${path}`);
  return response;
}

const a = await recruit('Synthetic Recruiter A');
const b = await recruit('Synthetic Recruiter B');
const unauth = client();

for (const name of ['recruiter_profiles', 'interviews', 'interview_results', 'candidate_invitations']) {
  const { error } = await unauth.from(name).select(name === 'recruiter_profiles' ? 'user_id' : name === 'interviews' ? 'interview_id' : 'id');
  assert.ok(error, `Anonymous select unexpectedly permitted for ${name}`);
}
await call('/dashboard', 307);
await call('/api/recruiter/interviews', 401);
await call('/api/recruiter/session', 401, { method: 'POST' });
for (const route of ['/api/ai-model', '/api/resume-match']) {
  await call(route, 401, { method: 'POST', body: {} });
  await call(route, 400, { method: 'POST', body: {}, token: a.token });
}

const graphInput = {
  jobPosition: 'Synthetic role', jobDescription: 'Maintain the synthetic queue dashboard.',
  duration: '15 Min', type: ['Technical'],
};
await call('/api/ai-model', 400, {
  method: 'POST', token: b.token, body: { ...graphInput, recruiterId: a.id },
});
await call('/api/ai-model', 400, {
  method: 'POST', token: b.token, body: { ...graphInput, resumeEvidence: [] },
});

const aAuth = await call('/api/recruiter/session', 200, { method: 'POST', token: a.token });
const aCookie = aAuth.headers.get('set-cookie');
assert.ok(aCookie?.includes('HttpOnly') && aCookie.includes('SameSite=lax'));
assert.ok((await aAuth.json()).profileSaved, 'A profile did not persist.');
const bAuth = await call('/api/recruiter/session', 200, { method: 'POST', token: b.token });
assert.ok((await bAuth.json()).profileSaved, 'B profile did not persist.');
await call('/dashboard', 200, { cookie: aCookie.split(';')[0] });
const outsideProfile = await b.db.from('recruiter_profiles').select('user_id').eq('user_id', a.id);
assert.ok(!outsideProfile.error && outsideProfile.data.length === 0);

const aId = randomUUID();
const bId = randomUUID();
const interview = {
  jobPosition: 'Synthetic Engineer',
  jobDescription: 'Develop a repeatable test for a synthetic product.',
  duration: '15 Min',
  type: ['Technical'],
  questionList: [{ question: 'How did you verify your test?', type: 'Technical' }],
};
const endpoint = '/api/recruiter/interviews';
await call(endpoint, 400, { method: 'POST', token: a.token, body: { ...interview, interviewId: aId, owner_id: b.id } });
await call(endpoint, 201, { method: 'POST', token: a.token, body: { ...interview, interviewId: aId } });
await call(endpoint, 200, { method: 'POST', token: a.token, body: { ...interview, interviewId: aId } });
await call(endpoint, 201, { method: 'POST', token: b.token, body: { ...interview, interviewId: bId } });
const listing = await call(endpoint, 200, { token: a.token });
assert.deepEqual((await listing.json()).interviews.map(({ interview_id }) => interview_id), [aId]);
await call(`${endpoint}/${aId}`, 200, { token: a.token });
await call(`${endpoint}/${aId}`, 404, { token: b.token });
await call(`${endpoint}/${aId}`, 404, { method: 'DELETE', token: b.token });

const candidate = `/api/interview/${aId}`;
const invitations = `${endpoint}/${aId}/invitations`;
await call(candidate, 404);
await call(candidate, 404, { method: 'POST', body: { token: '0'.repeat(64) } });
await call(invitations, 404, { method: 'POST', token: b.token });
const issued = await call(invitations, 201, { method: 'POST', token: a.token });
const { invitation } = await issued.json();
assert.ok(/^[a-f0-9]{64}$/.test(invitation.token), 'Invitation token was missing or malformed.');
const metadata = await call(invitations, 200, { token: a.token });
const entries = (await metadata.json()).invitations;
assert.ok(entries.length === 1 && !Object.keys(entries[0]).some((key) => /token|hash/.test(key)));
const direct = await a.db.from('candidate_invitations').select('token_hash').eq('id', invitation.id);
assert.ok(direct.error, 'The token hash was readable over PostgREST.');
await call(`/api/interview/${bId}`, 404, { method: 'POST', body: { token: invitation.token } });

const redeem = () => fetch(app + candidate, {
  method: 'POST', headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ token: invitation.token }),
  signal: AbortSignal.timeout(15_000),
});
const attempts = await Promise.all([redeem(), redeem(), redeem()]);
assert.deepEqual(attempts.map(({ status }) => status).sort(), [200, 409, 409]);
const redeemed = attempts.find(({ status }) => status === 200);
const details = await redeemed.json();
const candidateCookie = redeemed.headers.get('set-cookie');
assert.ok(candidateCookie?.includes('HttpOnly') && candidateCookie.includes('SameSite=strict') &&
  candidateCookie.includes(`Path=${candidate}`), 'Candidate cookie was missing required flags.');
assert.deepEqual(Object.keys(details).sort(), ['duration', 'interview_id', 'jobPosition', 'questionList']);
assert.deepEqual(Object.keys(details.questionList[0]), ['question']);
const cookie = candidateCookie.split(';')[0];
await call(candidate, 200, { cookie });
await call(`/api/interview/${bId}`, 404, { cookie });

await call(invitations, 404, { token: b.token, method: 'DELETE', body: { id: invitation.id } });
await call(invitations, 200, { token: a.token, method: 'DELETE', body: { id: invitation.id } });
await call(candidate, 410, { cookie });
await call(candidate, 410, { method: 'POST', body: { token: invitation.token } });
for (const path of ['/api/ai-feedback', '/api/send-email', '/api/create-second-round-interview']) {
  await call(path, 403, { method: 'POST', body: {}, token: a.token });
}
await call(`${endpoint}/${aId}`, 200, { token: a.token, method: 'DELETE' });
await call(`${endpoint}/${aId}`, 404, { token: a.token });
await call(candidate, 404, { cookie });
await call('/api/recruiter/session', 204, { method: 'DELETE' });
console.log('Isolated Supabase Auth, PostgREST, recruiter HTTP and candidate invitation checks passed.');
