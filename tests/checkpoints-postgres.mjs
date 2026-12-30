import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import pg from 'pg';
import { observeInterview } from '../lib/agents/observations.js';
import { runDurableObservation } from '../lib/agents/durableObservations.js';
import { createCheckpointStorage, setupCheckpointStorage } from '../lib/agents/checkpointStorage.js';

const socket = process.argv[2];
assert.match(socket, /^\/tmp\/voice-phase1b-pg\.[A-Za-z0-9]+\/socket$/);
const admin = new pg.Pool({ host: socket, user: 'voice_phase1b', database: 'postgres' });
const runtime = new pg.Pool({ host: socket, user: 'voice_checkpoint_runtime', database: 'postgres' });
const token = randomBytes(32).toString('hex');
const samples = [];
const storage = createCheckpointStorage(runtime, { onMetric: (name, ms) => samples.push([name, ms]) });
const synthetic = 'SYNTHETIC_CHECKPOINT_SOURCE verified a staging queue.';
const transcript = [{ role: 'assistant', text: 'SYNTHETIC_PRIVATE_QUESTION What did you verify?' }, { role: 'user', text: synthetic }];
const owner = '10000000-0000-4000-8000-000000000001';
const foreignOwner = '10000000-0000-4000-8000-000000000002';

async function cell(pool, sql, args = []) {
  return (await pool.query(sql, args)).rows[0]?.value;
}

async function finish(call, action, claim = null, report = null) {
  return cell(admin, 'select public.voice_finish($1,$2,$3,$4,$5) as value', [token,call,action,claim,report]);
}

async function fixture(recruiter = owner) {
  const interview = randomUUID();
  const client = await admin.connect();
  let invite;
  try {
    await client.query('begin');
    await client.query(`insert into public.interviews(interview_id,owner_id,"jobPosition",duration,"questionList")
      values($1,$2,'Synthetic position','5 Min','[{"question":"How did you verify the staging queue?"}]')`,
    [interview, recruiter]);
    await client.query("select set_config('request.jwt.claim.sub',$1,true)", [recruiter]);
    invite = await cell(client, 'select public.issue_interview_invitation($1) as value', [interview]);
    await client.query('commit');
  } finally {
    client.release();
  }
  const session = await cell(admin, 'select public.redeem_interview_invitation($1,$2) as value', [interview, invite.token]);
  const candidate = await cell(admin, 'select public.voice_candidate($1,$2,true) as value', [interview, session.session]);
  const attempt = candidate.attempt.id;
  const call = await cell(admin, 'select provider_call_id as value from public.voice_attempts where id=$1', [attempt]);
  const now = Date.now();
  const payload = transcript.map((turn, index) => ({ ...turn, ms: now - 2 + index }));
  assert.equal((await cell(admin, "select public.voice_event($1,$2,'report',$3,$4::jsonb) as value",
    [token, call, now, JSON.stringify(payload)])).status, 'accepted');
  const claim = (await finish(call,'claim')).claim;
  assert.ok(claim);
  return { interview, attempt, call, claim, invite: invite.id };
}

const scopeFor = ({ call, claim }) => ({ call, claim });
const run = (fixture, options = {}) => runDurableObservation(scopeFor(fixture), { storage, ...options });
const threadId = (attempt) => cell(admin, 'select thread_id as value from agent_checkpoint.threads where attempt_id=$1', [attempt]);

function processRun(fixture, options = {}) {
  const output = execFileSync(process.execPath, ['--disable-warning=MODULE_TYPELESS_PACKAGE_JSON', 'tests/checkpoint-worker.mjs', socket], {
    input: JSON.stringify({ scope: scopeFor(fixture), ...options }), stdio: ['pipe','pipe','inherit'], timeout: 15_000,
  });
  const result = JSON.parse(output);
  samples.push(...result.metrics);
  return result;
}

async function reClaim(target) {
  await admin.query("update public.voice_attempts set claim_until=clock_timestamp()-interval '1 second' where id=$1", [target.attempt]);
  const renewed = await finish(target.call,'claim');
  assert.equal(renewed.status, 'ok');
  return { ...target, claim: renewed.claim };
}

async function bytesFor(thread) {
  const rows = await admin.query(`select checkpoint::text as data,metadata::text as metadata from agent_checkpoint.checkpoints where thread_id=$1`, [thread]);
  const blobs = await admin.query(`select channel,blob from agent_checkpoint.checkpoint_blobs where thread_id=$1
    union all select channel,blob from agent_checkpoint.checkpoint_writes where thread_id=$1`, [thread]);
  const bytes = [...rows.rows.flatMap(({ data, metadata }) => [Buffer.from(data), Buffer.from(metadata)]),
    ...blobs.rows.map(({ blob }) => blob ?? Buffer.alloc(0))];
  return { bytes: Buffer.concat(bytes), count: rows.rowCount, channels: blobs.rows.map(({ channel }) => channel) };
}

try {
  await admin.query('alter role voice_checkpoint_runtime login');
  await admin.query("insert into recruiter_private.voice_worker(token_hash) values(sha256(convert_to($1,'UTF8')))", [token]);
  const policies = await readFile(new URL('../supabase/checkpoint-storage-v1.sql', import.meta.url), 'utf8');
  await setupCheckpointStorage(admin, policies);
  await setupCheckpointStorage(admin, policies);

  const baselineStart = performance.now();
  const baseline = await observeInterview(transcript, { scope: { kind: 'offline' } });
  const baselineMs = performance.now() - baselineStart;
  assert.equal(baseline.status, 'completed');

  const normal = await fixture();
  const normalStart = performance.now();
  const continuous = await run(normal);
  const continuousMs = performance.now() - normalStart;
  assert.deepEqual(continuous.value, baseline.value);
  assert.equal(continuous.diagnostics.dispatchCount, 1);

  const stopped = await fixture();
  const initial = processRun(stopped, { pauseAfter: 'draft' });
  assert.deepEqual(initial.stages, ['prepare','draft']);
  assert.equal(initial.status, 'paused');
  assert.equal(initial.dispatches, 1);
  const id = await threadId(stopped.attempt);
  const before = await bytesFor(id);
  assert.ok(before.count >= 4 && before.channels.includes('references'));
  assert.equal(await cell(admin, 'select count(*) as value from agent_checkpoint.checkpoint_writes where thread_id=$1', [id]) > 0, true);
  for (const forbidden of ['SYNTHETIC_CHECKPOINT_SOURCE','SYNTHETIC_PRIVATE_QUESTION',token,stopped.claim,stopped.call]) {
    assert.ok(!before.bytes.includes(Buffer.from(forbidden)), 'Private source or binding material was checkpointed.');
  }
  const resumedScope = await reClaim(stopped);
  await assert.rejects(() => run(stopped), { code: 'denied' });
  const resumed = processRun(resumedScope);
  assert.notEqual(resumed.pid, initial.pid);
  assert.deepEqual(resumed.stages, ['verify']);
  assert.equal(resumed.status, 'completed');
  assert.equal(resumed.dispatches, 1);
  assert.equal(resumed.quoteVerified, true);
  const current = await run(resumedScope, { onStage() { assert.fail('A terminal graph was executed again.'); } });
  assert.deepEqual(current.value, baseline.value);
  const finalSize = (await bytesFor(id)).bytes.length;

  const flaky = await fixture();
  const pausedFailure = processRun(flaky, { pauseAfter: 'draft', transient: true });
  assert.equal(pausedFailure.status, 'paused');
  assert.equal(pausedFailure.dispatches, 1);
  const afterFailure = processRun(await reClaim(flaky));
  assert.deepEqual(afterFailure.stages, ['draft','verify']);
  assert.equal(afterFailure.status, 'completed');
  assert.equal(afterFailure.dispatches, 2);

  const spent = await fixture();
  const stoppedBeforeDispatch = processRun(spent, { pauseAfter: 'prepare' });
  assert.equal(stoppedBeforeDispatch.dispatches, 0);
  // Model reservations take effect even when the process disappears before returning a model result.
  await storage.withAttempt(scopeFor(spent), async ({ reserve }) => {
    assert.equal(await reserve(), 1);
    assert.equal(await reserve(), 2);
    assert.equal(await reserve(), null);
  });
  const exhausted = processRun(await reClaim(spent));
  assert.equal(exhausted.dispatches, 2);
  assert.equal(exhausted.status, 'failed');

  const invalid = await fixture();
  processRun(invalid, { pauseAfter: 'prepare' });
  const badThread = await threadId(invalid.attempt);
  await admin.query("update agent_checkpoint.checkpoint_blobs set type='json',blob=convert_to('999','UTF8') where thread_id=$1 and channel='version'", [badThread]);
  await assert.rejects(() => run(invalid), { code: 'invalid_checkpoint' });
  await admin.query('delete from recruiter_private.voice_turns where attempt_id=$1', [invalid.attempt]);
  await assert.rejects(() => run(invalid), { code: 'stale_source' });
  const modified = await fixture();
  processRun(modified, { pauseAfter: 'prepare' });
  await admin.query("update recruiter_private.voice_turns set body='Synthetic changed source after checkpoint.' where attempt_id=$1 and role='user'", [modified.attempt]);
  await assert.rejects(() => run(modified), { code: 'stale_source' });

  const other = await fixture(foreignOwner);
  processRun(other, { pauseAfter: 'prepare' });
  const otherThread = await threadId(other.attempt);
  await assert.rejects(() => run({ ...other, claim: resumedScope.claim }), { code: 'denied' });
  const direct = await runtime.connect();
  try {
    assert.equal(await cell(direct, 'select count(*)::int as value from agent_checkpoint.checkpoints'), 0);
    await direct.query("select set_config('voice_agent.thread',$1,false),set_config('voice_agent.claim',$2,false)", [otherThread, resumedScope.claim]);
    assert.equal(await cell(direct, 'select count(*)::int as value from agent_checkpoint.checkpoints'), 0);
    await assert.rejects(() => direct.query('select body from recruiter_private.voice_turns'), { code: '42501' });
    await assert.rejects(() => direct.query('create table agent_checkpoint.forbidden(id int)'), { code: '42501' });
  } finally {
    await direct.query('reset voice_agent.thread; reset voice_agent.claim');
    direct.release();
  }
  for (const role of ['anon','authenticated','service_role']) {
    assert.equal(await cell(admin, "select has_schema_privilege($1,'agent_checkpoint','USAGE') as value", [role]), false);
  }
  await admin.query('update public.candidate_invitations set revoked_at=clock_timestamp() where id=$1', [other.invite]);
  await assert.rejects(() => run(other), { code: 'denied' });

  let unblock;
  let acquired;
  const holding = new Promise((resolve) => { acquired = resolve; });
  const open = storage.withAttempt(scopeFor(normal), async () => {
    acquired();
    await new Promise((resolve) => { unblock = resolve; });
  });
  await holding;
  try {
    await assert.rejects(() => run(normal), { code: 'busy' });
  } finally {
    unblock();
    await open;
  }
  const transcriptRows = await cell(admin,'select agent_checkpoint.source_snapshot($1) as value',[normal.attempt]);
  const report = { ...continuous.value, observations: continuous.value.observations.map((value) => ({
    ...value,turnId: transcriptRows[value.turn - 1].id,
  })) };
  assert.equal((await finish(normal.call,'publish',normal.claim,report)).status,'completed');
  assert.equal((await finish(normal.call,'publish',normal.claim,report)).status,'completed');
  assert.equal(await cell(admin,'select count(*)::int as value from public.interview_results where voice_attempt_id=$1',[normal.attempt]),1);
  await assert.rejects(() => run(normal), { code: 'denied' });

  await admin.query("update agent_checkpoint.threads set expires_at=clock_timestamp()-interval '1 second' where thread_id=$1", [id]);
  await assert.rejects(() => run(resumedScope), { code: 'denied' });
  assert.ok(Number(await cell(admin, 'select agent_checkpoint.purge_expired() as value')) >= 2);
  assert.equal((await bytesFor(id)).count, 0);
  await admin.query('delete from public.interviews where interview_id=$1', [normal.interview]);
  assert.equal(await threadId(normal.attempt), undefined);

  const latency = Object.fromEntries(['write','pending_write','restore'].map((name) => {
    const times = samples.filter(([key]) => key === name).map(([, ms]) => ms).sort((a,b) => a-b);
    return [name, { n: times.length, p50Ms: Number(times[Math.ceil(times.length / 2) - 1].toFixed(2)) }];
  }));
  console.log(JSON.stringify({
    uninterrupted: { baselineMs: Number(baselineMs.toFixed(2)), postgresMs: Number(continuousMs.toFixed(2)), dispatches: 1 },
    recoveredAcrossProcesses: 2, completedStagesRepeated: 0, dispatchesAfterNormalResume: resumed.dispatches,
    dispatchesAfterTransientResume: afterFailure.dispatches, duplicatePublications: 0, restoredBytes: finalSize, latency,
  }));
  console.log('Official PostgreSQL checkpoints passed restart, privacy, isolation, lease, budget, and deletion checks.');
} finally {
  await Promise.all([admin.end(),runtime.end()]);
}
