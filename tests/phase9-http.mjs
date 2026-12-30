import { reviewResume } from '../lib/agents/preparation.js';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { invitationEmailDraft } from '../lib/invitationDraft.js';

function loopback(value) {
  const url = new URL(value);
  assert.ok(url.protocol === 'http:' && url.hostname === '127.0.0.1' && url.port && !url.username && !url.password);
  return url.origin;
}
const app = loopback(process.env.PHASE1B_APP_URL);
const database = loopback(process.env.PHASE1B_SUPABASE_URL);
let requests = 0;
async function call(path, status, { token, cookie, body, method = body ? 'POST' : 'GET' } = {}) {
  const headers = { Origin:app };
  if (token) headers.Authorization = 'Bearer ' + token;
  if (cookie) headers.Cookie = cookie;
  if (body && !(body instanceof FormData)) headers['Content-Type'] = 'application/json';
  const reply = await fetch(app + path, { method, headers, redirect:'manual', signal:AbortSignal.timeout(40_000),
    body:body instanceof FormData ? body : body && JSON.stringify(body) });
  assert.equal(reply.status,status,method + ' ' + path.replace(/[a-f0-9-]{36}/g,'{id}'));
  requests++;
  return reply;
}
async function recruiter() {
  const client = createClient(database,process.env.PHASE1B_SUPABASE_ANON_KEY,{
    auth:{ persistSession:false,autoRefreshToken:false,detectSessionInUrl:false },
  });
  const { data,error } = await client.auth.signUp({ email:'phase9-'+randomUUID()+'@example.test',password:'Synthetic!'+randomUUID() });
  assert.ok(!error && data.session);
  return data.session.access_token;
}
const [token, foreign] = await Promise.all([recruiter(),recruiter()]);
const settings = { experience:'Junior',difficulty:'Mixed',mix:{ Easy:50,Medium:50,Hard:0 },questionCount:2,adaptiveFollowUps:false };
const input = { jobPosition:'Synthetic queue reliability engineer',jobDescription:'Verify queue monitoring alerts.',
  duration:'5 Min',type:['Technical','Project-Based'],settings };
await call('/api/ai-model',401,{ body:input });
const warn = await (await call('/api/ai-model',400,{ token,body:{ ...input,settings:{ ...settings,questionCount:20 } } })).json();
assert.match(warn.error,/at most/);
const { interviewQuestions: jdQuestions } = await (await call('/api/ai-model',200,{ token,body:input })).json();
assert.deepEqual(jdQuestions.map(({ difficulty })=>difficulty),['Easy','Medium']);

const resume = 'I verified queue monitoring alerts with a synthetic load fixture for a class project. I documented the test setup.';
const file = new FormData();
file.append('file',new Blob([resume]),'synthetic.txt');
assert.equal((await (await call('/api/resume-extract',200,{ token,body:file })).json()).text,resume);
const match = await (await call('/api/resume-match',200,{ token,body:{ jobPosition:input.jobPosition,jobDescription:input.jobDescription,resumeText:resume } })).json();
assert.deepEqual(Object.keys(match).sort(),['matched','missing','score']);
const { value: { evidence } } = await reviewResume({ jobPosition:input.jobPosition,jobDescription:input.jobDescription,resumeText:resume },{ scope:{ kind:'offline' } });
assert.equal(evidence.length,1);
const { interviewQuestions: questions } = await (await call('/api/ai-model',200,{
  token,body:{ ...input,resume,resumeEvidence:evidence },
})).json();
assert.ok(questions.some(({ grounding })=>grounding.resume.includes('E1')));
const [first,...rest] = questions.map(({ type,difficulty,question })=>({ type,difficulty,question }));
const edited = { ...first,question:'What does queue monitoring mean, and what is one simple example?' };
const interviewId = randomUUID();
const { settings: configuration, ...publication } = input;
const post = { ...publication,settings:configuration,interviewId,questionList:[edited,...rest] };
await call('/api/recruiter/interviews',400,{ token,body:{ ...post,questionList:[edited] } });
await call('/api/recruiter/interviews',201,{ token,body:post });
const source = '/api/recruiter/interviews/'+interviewId;
const { interview } = await (await call(source,200,{ token })).json();
assert.deepEqual(interview.settings,settings);
assert.deepEqual(interview.questionList[0],edited);

const endpoint = '/api/create-second-round-interview';
await call(endpoint,404,{ token:foreign,body:{ interviewId } });
await call(endpoint,400,{ token,body:{ interviewId,ownerId:randomUUID() } });
const results = await Promise.all([0,1].map(async()=> {
  const response = await fetch(app+endpoint,{ method:'POST',headers:{ 'Content-Type':'application/json',Authorization:'Bearer '+token },
    body:JSON.stringify({ interviewId }),signal:AbortSignal.timeout(20000) });
  requests++;
  return [response.status,(await response.json()).interview_id];
}));
assert.deepEqual(results.map(([status])=>status).sort(),[200,201]);
const [[,roundId],[,retryId]] = results;
assert.ok(roundId && roundId === retryId && roundId !== interviewId);
const roundPath = '/api/recruiter/interviews/'+roundId;
const round = (await (await call(roundPath,200,{ token })).json()).interview;
assert.equal(round.originalInterviewId,interviewId);
assert.equal(round.isSecondRound,true);
assert.deepEqual(round.questionList,interview.questionList);
await call(endpoint,404,{ token,body:{ interviewId:roundId } });
await call(roundPath,404,{ token:foreign });
const { invitation:firstInvite,mockEmail } = await (await call(source+'/invitations',201,{ token,method:'POST' })).json();
const { invitation:secondInvite } = await (await call(roundPath+'/invitations',201,{ token,method:'POST' })).json();
assert.ok(mockEmail && firstInvite.token !== secondInvite.token);
const candidate = '/api/interview/'+roundId;
await call(candidate,404,{ body:{ token:firstInvite.token } });
const redemption = await call(candidate,200,{ body:{ token:secondInvite.token } });
const detail = await redemption.json();
assert.equal(detail.adaptiveFollowUps,false);
assert.deepEqual(detail.questionList[0],{ question:edited.question });
assert.ok(!('settings' in detail));
const cookie = redemption.headers.get('set-cookie')?.split(';')[0];
assert.ok(cookie);
const attempt = async (action,rest={})=>(await (await call(candidate+'/attempt',200,{ cookie,body:{ action,...rest } })).json());
await attempt('create',{ consent:true });
await attempt('start');
const response = await attempt('answer',{ question:1 });
assert.equal(response.actionStatus,'follow_up_disabled');
assert.equal(response.attempt.followUp,null);
const message = invitationEmailDraft(app+candidate+'#invite='+secondInvite.token);
await call('/api/send-email',401,{ body:{ ...message,to:'candidate@example.test' } });
await call('/api/send-email',400,{ token,body:{ ...message,to:'candidate@example.com' } });
assert.deepEqual(await (await call('/api/send-email',200,{ token,body:{ ...message,to:'candidate@example.test' } })).json(),
  { status:'simulated',delivered:false });
console.log(JSON.stringify({ suite:'phase9-configured-http', requests, syntheticRecruiters:2,
  plannerMode: process.env.OPENROUTER_PLANNER_MODE, adaptiveFollowUpsDisabled:true, duplicateRounds:0, simulatedDeliveries:1 }));
