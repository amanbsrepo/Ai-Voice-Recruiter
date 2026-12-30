import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import pg from 'pg';
import { createCheckpointStorage } from '../lib/agents/checkpointStorage.js';
import { queueObservationReview, runObservationReview } from '../lib/agents/observationReview.js';

const socket = process.argv[2];
assert.match(socket, /^\/tmp\/voice-phase1b-pg\.[A-Za-z0-9]+\/socket$/);
const db = new pg.Pool({ host: socket, user: 'voice_phase1b', database: 'postgres' });
const runtime = new pg.Pool({ host: socket, user: 'voice_checkpoint_runtime', database: 'postgres' });
const storage = createCheckpointStorage(runtime);
const owner = '10000000-0000-4000-8000-000000000001';
const other = '10000000-0000-4000-8000-000000000002';
const token = randomBytes(32).toString('hex');
const answer = '🔧 SYNTHETIC_PRIVATE_FIRST I checked the fixture.';
const replacement = 'SYNTHETIC_PRIVATE_SECOND I wrote a repeatable regression test. ' + '🔧'.repeat(180);
const note = 'SYNTHETIC_PRIVATE_REVIEW_NOTE';
const samples = [];
const openings = [];
const resumptions = [];
let unauthorized = 0;
let stale = 0;

async function cell(client, sql, values) {
  return (await client.query(sql, values)).rows[0]?.value;
}

async function actorQuery(actor, sql, values, role = 'authenticated') {
  const client = await db.connect();
  try {
    await client.query('begin');
    await client.query(role === 'anon' ? 'set local role anon' : 'set local role authenticated');
    await client.query("select set_config('request.jwt.claim.sub',$1,true)", [actor]);
    const value = await cell(client, sql, values);
    await client.query('commit');
    return value;
  } catch (error) {
    await client.query('rollback');
    throw error;
  } finally {
    client.release();
  }
}

async function seed() {
  const interview = randomUUID();
  await db.query(`insert into public.interviews(interview_id,owner_id,"jobPosition",duration,"questionList")
    values($1,$2,'Synthetic review','5 Min','[{"question":"How did you verify the project?"}]')`, [interview, owner]);
  const invite = await actorQuery(owner, 'select public.issue_interview_invitation($1) as value', [interview]);
  const redeemed = await cell(db, 'select public.redeem_interview_invitation($1,$2) as value', [interview,invite.token]);
  const voice = await cell(db, 'select public.voice_candidate($1,$2,true) as value', [interview,redeemed.session]);
  const attempt = voice.attempt.id;
  const call = await cell(db, 'select provider_call_id as value from public.voice_attempts where id=$1', [attempt]);
  const ms = Date.now();
  const report = [
    { role: 'assistant', text: 'Synthetic question?', ms: ms - 2 },
    { role: 'user', text: answer, ms: ms - 1 },
    { role: 'user', text: replacement, ms },
  ];
  assert.equal((await cell(db, "select public.voice_event($1,$2,'report',$3,$4::jsonb) as value",
    [token,call,ms,JSON.stringify(report)])).status,'accepted');
  const claim = await finish(call,'claim');
  return { interview, attempt, invite: invite.id, call, claim: claim.claim, turns: claim.turns };
}

const scope = ({ call, claim }) => ({ call, claim });
const finish = (call, action, claim, report) => cell(db,
  'select public.voice_finish($1,$2,$3,$4,$5) as value', [token,call,action,claim ?? null,report ?? null]);
const reviews = ({ interview }, actor = owner) => actorQuery(actor,'select public.list_observation_reviews($1) as value',[interview]);
const read = ({ interview, review }, actor = owner) => actorQuery(actor,
  'select public.read_observation_review($1,$2) as value',[interview,review]);
const decisionSql = 'select public.decide_observation_review($1,$2,$3,$4,$5,$6,$7) as value';
const decide = ({ interview, review }, draft, action, { actor = owner, turn = null, note = null, role } = {}) =>
  actorQuery(actor, decisionSql, [interview,review,draft.version,draft.fingerprint,action,turn,note],role);
const published = ({ attempt }) => cell(db, 'select conversation_transcript as value from public.interview_results where voice_attempt_id=$1',[attempt]);

function fresh(job) {
  const output = execFileSync(process.execPath, ['--disable-warning=MODULE_TYPELESS_PACKAGE_JSON','tests/observation-review-worker.mjs',socket],
    { input: JSON.stringify(job), stdio: ['pipe','pipe','inherit'], timeout: 15_000 });
  const decoded = JSON.parse(output);
  samples.push(...decoded.samples);
  return decoded;
}

async function start() {
  const record = await seed();
  const first = fresh({ scope: scope(record), turns: record.turns });
  assert.equal(first.result.status, 'pending');
  assert.equal(first.result.modelDispatches, 1);
  const [review] = await reviews(record);
  assert.equal(review.status, 'pending');
  assert.equal(await published(record), undefined);
  openings.push(first.ms);
  return { ...record, review: review.id, first };
}

function resume(record, receipt, options = {}) {
  const run = fresh({ scope: { reviewId: record.review, resumeKey: receipt.resumeKey }, ...options });
  if (run.result) resumptions.push(run.ms);
  return run;
}

async function bytesFor(thread) {
  const { rows } = await db.query(`select convert_to(checkpoint::text || metadata::text,'UTF8') as content
    from agent_checkpoint.checkpoints where thread_id=$1
    union all select blob from agent_checkpoint.checkpoint_blobs where thread_id=$1
    union all select blob from agent_checkpoint.checkpoint_writes where thread_id=$1`,[thread]);
  return Buffer.concat(rows.flatMap(({ content }) => content ?? []));
}

try {
  await db.query(`insert into recruiter_private.voice_worker(token_hash) values(sha256(convert_to($1,'UTF8')))
    on conflict (singleton) do update set token_hash=excluded.token_hash`,[token]);
  const normal = await start();
  const normalApproval = await decide(normal,await read(normal),'approve');
  const normalResult = resume(normal,normalApproval);
  assert.deepEqual(normalResult.result,{ status:'approved',dispatches:1 });
  assert.deepEqual(normalResult.stages,['validated_decision']);
  assert.equal((await published(normal)).observations[0].quote,answer);
  const first = await start();
  const draft = await read(first);
  assert.equal(draft.draft.observations[0].quote, answer);
  assert.equal(await read(first, other), null);
  assert.equal(await reviews(first, other), null);
  assert.equal((await decide(first,draft,'approve',{ actor: other })).status,'denied');
  unauthorized++;
  await assert.rejects(() => decide(first,draft,'approve',{ actor: '', role: 'anon' }), { code: '42501' });
  unauthorized++;
  await assert.rejects(() => finish(first.call,'publish',first.claim,draft.draft), { code: '42501' });
  unauthorized++;
  // Recruiter review remains independent of an active candidate browser session.
  await db.query(`update public.candidate_invitations set redeemed_at=clock_timestamp()-interval '2 hours',
    session_expires_at=clock_timestamp()-interval '1 hour' where id=$1`,[first.invite]);
  const recorded = await decide(first,draft,'approve',{ note });
  assert.equal(recorded.status,'recorded');
  const interrupted = resume(first, recorded, { failBeforeApply: true });
  assert.equal(interrupted.failure,'synthetic_lost_after_resume');
  assert.deepEqual(interrupted.stages,['validated_decision']);
  assert.equal(await published(first), undefined);
  const restarted = resume(first, await decide(first,draft,'resume'));
  assert.notEqual(restarted.pid,first.first.pid);
  assert.deepEqual(restarted.stages,[]);
  assert.deepEqual(restarted.result,{ status:'approved',dispatches:1 });
  assert.equal((await published(first)).observations[0].quote, answer);
  assert.equal((await decide(first,draft,'approve',{ note })).status, 'approved');
  assert.equal((await read(first)).note,note);
  const thread = await cell(db,'select thread_id as value from agent_checkpoint.observation_reviews where id=$1',[first.review]);
  const bytes = await bytesFor(thread);
  assert.ok(bytes.length > 0 && bytes.includes(Buffer.from(first.review)));
  assert.ok(await cell(db,`select exists(select 1 from agent_checkpoint.checkpoint_writes
    where thread_id=$1 and channel='__interrupt__') as value`,[thread]),'The dynamic interrupt must be stored in PostgreSQL.');
  for (const secret of [answer,'SYNTHETIC_PRIVATE_SECOND',note,first.claim,recorded.resumeKey,token]) {
    assert.ok(!bytes.includes(Buffer.from(secret)), 'Checkpoint rows must exclude report text, notes and credentials.');
  }

  const revised = await start();
  const v1 = await read(revised);
  assert.equal((await decide(revised,v1,'revise',{ turn:first.turns[2].id })).status,'invalid_decision');
  unauthorized++;
  const changed = await decide(revised,v1,'revise',{ turn:revised.turns[2].id, note:'Use the more concrete example.' });
  assert.equal(resume(revised,changed).result.status,'pending');
  const v2 = await read(revised);
  assert.equal(v2.version,2);
  assert.notEqual(v1.fingerprint,v2.fingerprint);
  assert.equal(v2.draft.observations[0].quote,[...replacement].slice(0,175).join(''));
  assert.ok(v2.draft.observations[0].quote.length<=350);
  assert.equal((await decide(revised,v1,'approve')).status,'stale_version');
  stale++;
  const approved = await decide(revised,v2,'approve');
  assert.equal(resume(revised,approved).result.dispatches,1);
  assert.equal((await published(revised)).observations[0].turnId,revised.turns[2].id);

  const discarded = await start();
  const discardDraft = await read(discarded);
  const choices = await Promise.all([
    decide(discarded,discardDraft,'discard'),decide(discarded,discardDraft,'discard',{ note:'A conflicting decision.' }),
  ]);
  assert.deepEqual(choices.map(({ status }) => status).sort(), ['decision_conflict','recorded']);
  const winner = choices.find(({ status }) => status === 'recorded');
  let release;
  let acquired;
  const held = new Promise((resolve) => { acquired = resolve; });
  const lock = storage.withReview({ reviewId:discarded.review,resumeKey:winner.resumeKey }, async () => {
    acquired();
    await new Promise((resolve) => { release = resolve; });
  });
  await held;
  try {
    await assert.rejects(() => runObservationReview({ reviewId:discarded.review,resumeKey:winner.resumeKey },{ storage }),{ code:'busy' });
  } finally {
    release();
    await lock;
  }
  assert.equal(resume(discarded,winner).result.status,'discarded');
  assert.equal(await published(discarded),undefined);
  assert.equal((await decide(discarded,discardDraft,'approve')).status,'decision_conflict');

  for (const scenario of ['modified','missing','expired','revoked','deleted']) {
    const item = await start();
    const current = await read(item);
    const receipt = await decide(item,current,'approve');
    if (scenario === 'modified') await db.query("update recruiter_private.voice_turns set body='Changed synthetic evidence.' where id=$1",[item.turns[1].id]);
    if (scenario === 'missing') await db.query('delete from recruiter_private.voice_turns where id=$1',[item.turns[1].id]);
    if (scenario === 'expired') await db.query("update agent_checkpoint.threads set expires_at=now()-interval '1 second' where attempt_id=$1 and version=2",[item.attempt]);
    if (scenario === 'revoked') await db.query('update public.candidate_invitations set revoked_at=now() where id=$1',[item.invite]);
    const oldThread = await cell(db,'select thread_id as value from agent_checkpoint.observation_reviews where id=$1',[item.review]);
    if (scenario === 'deleted') {
      await db.query('delete from public.interviews where interview_id=$1',[item.interview]);
      assert.equal((await bytesFor(oldThread)).length,0);
    }
    assert.equal(resume(item,receipt).failure,['modified','missing'].includes(scenario)?'stale_source':'denied');
    assert.equal(await published(item),undefined);
  }

  const publications = await cell(db,`select count(*)::integer as value from public.interview_results
    where voice_attempt_id in ($1,$2,$3)`,[normal.attempt,first.attempt,revised.attempt]);
  assert.equal(publications,3);
  assert.equal((await queueObservationReview(scope(revised),revised.turns,{ storage }).catch((error) => error.code)), 'denied');
  const percentile = (values) => {
    const ordered = [...values].sort((a,b) => a-b);
    return Number(ordered[Math.ceil(ordered.length/2)-1].toFixed(2));
  };
  console.log(JSON.stringify({
    reviewInterruptions:openings.length+1, successfulApplications:resumptions.length, unauthorizedRejected:unauthorized,
    staleVersionRejected:stale, disallowedSourceResumes:5, published:publications, duplicatePublications:0,
    completedDraftsRepeated:0, modelDispatchesPerAttempt:1, checkpointPayloadBytes:bytes.length,
    checkpointWriteP50Ms:percentile(samples.filter(([kind])=>kind==='write').map(([,ms])=>ms)),
    checkpointReadP50Ms:percentile(samples.filter(([kind])=>kind==='restore').map(([,ms])=>ms)),
    openP50Ms:percentile(openings), resumeP50Ms:percentile(resumptions),
  }));
  console.log('Dynamic PostgreSQL observation reviews passed fresh-process resume, recovery, evidence, authorization, and publication checks.');
} finally {
  await Promise.all([db.end(),runtime.end()]);
}
