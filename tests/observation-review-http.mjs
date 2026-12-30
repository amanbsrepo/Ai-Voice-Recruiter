import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';

function loopback(value) {
  const url = new URL(value);
  assert.ok(url.protocol==='http:' && url.hostname==='127.0.0.1' && url.port && !url.username && !url.password);
  return url.origin;
}
const app = loopback(process.env.PHASE1B_APP_URL);
const db = loopback(process.env.PHASE1B_SUPABASE_URL);
const key = process.env.PHASE1B_SUPABASE_ANON_KEY;
assert.ok(key);

async function recruiter() {
  const client = createClient(db,key,{ auth:{ persistSession:false,autoRefreshToken:false,detectSessionInUrl:false } });
  const { data,error } = await client.auth.signUp({
    email:'synthetic-phase7-'+randomUUID()+'@example.test',password:'Synthetic!'+randomUUID(),
  });
  assert.ok(!error && data.session);
  return data.session.access_token;
}

async function call(path,want,{ token,cookie,body,method=body===undefined?'GET':'POST' }={}) {
  const headers = {};
  if (token) headers.Authorization = 'Bearer '+token;
  if (cookie) headers.Cookie = cookie;
  if (body!==undefined) { headers.Origin=app; headers['Content-Type']='application/json'; }
  const reply = await fetch(app+path,{ method,headers,body:body===undefined?undefined:JSON.stringify(body),
    signal:AbortSignal.timeout(55_000),redirect:'manual' });
  assert.equal(reply.status,want,method+' '+path);
  return reply;
}

const owner = await recruiter();
const foreign = await recruiter();
const interviewId = randomUUID();
const parent = '/api/recruiter/interviews/'+interviewId;
const candidatePath = '/api/interview/'+interviewId;
const listing = parent+'/reviews';
await call('/api/recruiter/interviews',201,{ token:owner,body:{
  interviewId,jobPosition:'Synthetic review interview',jobDescription:'Evaluate local fixture checkpoint flows.',
  duration:'5 Min',type:['Technical'],questionList:[
    { type:'Technical',question:'How did you verify the change?' },
    { type:'Technical',question:'Which timestamps matter during an incident?' },
  ],
} });
const { invitation } = await (await call(parent+'/invitations',201,{ method:'POST',token:owner })).json();
const redemption = await call(candidatePath,200,{ body:{ token:invitation.token } });
const cookie = redemption.headers.get('set-cookie')?.split(';')[0];
assert.ok(cookie?.startsWith('candidate_invitation_session='));
const attempt = async (action, fields={}) => (await (await call(candidatePath+'/attempt',200,{ cookie,body:{ action,...fields } })).json());
await attempt('create',{ consent:true });
await attempt('start');
for (const question of [1,2]) {
  await attempt('answer',{ question });
  await attempt('advance',{ question });
}
const queued=await attempt('finish');
assert.equal(queued.actionStatus,'review_pending');
assert.equal(queued.attempt.reviewQueued,true);
const old=await attempt('finish');
assert.equal(old.actionStatus,'review_pending');
await call(listing,401,{ cookie });
await call(listing,404,{ token:foreign });
const { reviews }=await (await call(listing,200,{ token:owner })).json();
assert.equal(reviews.length,1);
const reviewPath=listing+'/'+reviews[0].id;
const v1=await (await call(reviewPath,200,{ token:owner })).json();
assert.equal(v1.status,'pending');
assert.equal((await (await call(parent,200,{ token:owner })).json()).interview.interview_results.length,0);
const version={ version:v1.version,fingerprint:v1.fingerprint };
await call(reviewPath,401,{ cookie,body:{ action:'approve',...version } });
await call(reviewPath,404,{ token:foreign,body:{ action:'approve',...version } });
await call(reviewPath,400,{ token:owner,body:{ action:'approve',...version,reviewerId:'forged' } });
await call(reviewPath,400,{ token:owner,body:{ action:'approve',...version,threadId:'foreign' } });
const selected=v1.options.find(({ turnId })=>turnId!==v1.draft.observations[0].turnId);
assert.ok(selected);
await call(reviewPath,200,{ token:owner,body:{ action:'revise',...version,replacement:selected.turnId,note:'Use the incident example.' } });
await call(reviewPath,409,{ token:owner,body:{ action:'approve',...version } });
const v2=await (await call(reviewPath,200,{ token:owner })).json();
assert.equal(v2.version,2);
assert.equal(v2.draft.observations[0].quote,selected.quote);
const approval={ action:'approve',version:v2.version,fingerprint:v2.fingerprint,note:'Verified the cited turn.' };
assert.equal((await (await call(reviewPath,200,{ token:owner,body:approval })).json()).status,'approved');
await call(reviewPath,200,{ token:owner,body:approval });
const result=(await (await call(parent,200,{ token:owner })).json()).interview.interview_results;
assert.equal(result.length,1);
assert.equal(result[0].conversation_transcript.observations[0].turnId,selected.turnId);
assert.ok(!JSON.stringify(result).includes(approval.note));
const emptyInvitation = (await (await call(parent+'/invitations',201,{ method:'POST',token:owner })).json()).invitation;
const emptyRedemption = await call(candidatePath,200,{ body:{ token:emptyInvitation.token } });
const emptyCookie = emptyRedemption.headers.get('set-cookie')?.split(';')[0];
for (const body of [{ action:'create',consent:true },{ action:'start' },{ action:'finish' }]) {
  await call(candidatePath+'/attempt',200,{ cookie:emptyCookie,body });
}
const latest=(await (await call(listing,200,{ token:owner })).json()).reviews;
assert.ok(latest.some(({ status })=>status==='insufficient_evidence'));
for (const path of ['/api/send-email','/api/create-second-round-interview']) await call(path,path === '/api/send-email' && process.env.INTERVIEW_PHASE9_LOCAL_MODEL === 'true' ? 400 : 403,{ token:owner,body:{} });
await call(parent,200,{ method:'DELETE',token:owner });
await call(reviewPath,404,{ token:owner });
console.log('Phase 7 loopback HTTP passed candidate and cross-recruiter denial, revision, stale approval, and single publication.');
