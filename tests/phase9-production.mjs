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
const supabase = createClient(db,process.env.PHASE1B_SUPABASE_ANON_KEY,{
  auth:{ persistSession:false,autoRefreshToken:false,detectSessionInUrl:false },
});
assert.ok(!process.env.OPENROUTER_API_KEY,'Verify the guard without hosted model credentials.');
const { data,error } = await supabase.auth.signUp({ email:'production-guard-'+randomUUID()+'@example.test',
  password:'Synthetic!'+randomUUID() });
assert.ok(!error && data.session);
const auth = { Authorization:'Bearer '+data.session.access_token,'Content-Type':'application/json' };
async function request(path,status,body) {
  const response = await fetch(app+path,{ method:body?'POST':'GET',headers:auth,body:body&&JSON.stringify(body),
    redirect:'manual',signal:AbortSignal.timeout(20000) });
  assert.equal(response.status,status,path.replace(/[a-f0-9-]{36}/g,'{id}'));
}
await request('/api/ai-model',503,{ jobPosition:'Synthetic test engineer',jobDescription:'Verify queue alerts.',
  duration:'5 Min',type:['Technical'] });
await request('/api/resume-match',503,{ jobPosition:'Synthetic test engineer',jobDescription:'Verify synthetic queue alerts.',
  resumeText:'Synthetic resume. I verified queue alerts during a classroom project and reported the outcome to reviewers.' });
await request('/api/send-email',403,{ to:'candidate@example.test',subject:'Synthetic',body:'Synthetic' });
await request('/api/voice/vapi',404,{});
await request('/api/interview/'+randomUUID()+'/attempt',404);
await request('/api/recruiter/interviews/'+randomUUID()+'/reviews',404);
console.log(JSON.stringify({ suite:'phase9-production',assertedRoutes:6,signedIn:true,mockDispatches:0 }));
