import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { RunnableLambda } from '@langchain/core/runnables';
import pg from 'pg';
import { AIError, freeLiveObservationModelId as modelId } from '../lib/ai.js';
import { localObservationModelId } from '../lib/ai/localModel.js';
import { createOfflineModel } from '../lib/ai/offlineModel.js';
import { createCheckpointStorage } from '../lib/agents/checkpointStorage.js';
import { runDurableObservation } from '../lib/agents/durableObservations.js';
import { queueObservationReview, runObservationReview } from '../lib/agents/observationReview.js';

const socket = process.argv[2];
assert.match(socket, /^\/tmp\/voice-phase1b-pg\.[A-Za-z0-9]+\/socket$/);
const admin = new pg.Pool({ host: socket, user: 'voice_phase1b', database: 'postgres' });
const runtime = new pg.Pool({ host: socket, user: 'voice_checkpoint_runtime', database: 'postgres' });
const storage = createCheckpointStorage(runtime);
const worker = randomBytes(32).toString('hex');
const owner = '10000000-0000-4000-8000-000000000001';
const other = '10000000-0000-4000-8000-000000000002';
const org = randomUUID();
const assistant = randomUUID();
const answer = 'I compared the queue delivery and enqueue timestamps in a synthetic exercise.';
const draftOptions = { modelId, recruiterControlled: true };

async function cell(db, sql, params = []) {
  return (await db.query(sql, params)).rows[0]?.value;
}

async function recruiter(actor, sql, params, role = 'authenticated') {
  const db = await admin.connect();
  try {
    await db.query('begin');
    await db.query(role === 'anon' ? 'set local role anon' : 'set local role authenticated');
    await db.query("select set_config('request.jwt.claim.sub',$1,true)", [actor]);
    const result = await cell(db, sql, params);
    await db.query('commit');
    return result;
  } catch (error) {
    await db.query('rollback');
    throw error;
  } finally {
    db.release();
  }
}

const finish = (call, action, claim = null) => cell(admin, 'select public.voice_finish($1,$2,$3,$4) as value',
  [worker, call, action, claim]);
const request = (f, begin = true, { actor = owner, token = worker, role } = {}) => recruiter(actor,
  'select public.request_observation_recovery($1,$2,$3,$4,$5,$6,$7) as value',
  [token, f.interview, f.attempt, f.invitation, org, assistant, begin], role);
const ledger = (f) => cell(admin, 'select dispatches as value from agent_checkpoint.threads where attempt_id=$1 and version=1', [f.attempt]);
const history = (f) => cell(admin, `select jsonb_object_agg(c.checkpoint_id, c.checkpoint) as value
  from agent_checkpoint.checkpoints c join agent_checkpoint.threads t on t.thread_id=c.thread_id
  where t.attempt_id=$1 and t.version=1`, [f.attempt]);

async function failedAttempt(error) {
  const interview = randomUUID();
  const call = randomUUID();
  await admin.query(`insert into public.interviews(interview_id,owner_id,"jobPosition",duration,"questionList")
    values($1,$2,'Synthetic recovery','5 Min','[{"question":"How did you test the queue?"}]')`, [interview, owner]);
  const invite = await recruiter(owner, 'select public.issue_interview_invitation($1) as value', [interview]);
  const candidate = await cell(admin, 'select public.redeem_interview_invitation($1,$2) as value', [interview, invite.token]);
  const action = (kind, reservation = null) => cell(admin,
    'select public.voice_live_attempt($1,$2,$3,$4,$5,$6,$7,$8,$9) as value',
    [worker, interview, candidate.session, invite.id, kind, org, assistant, reservation, kind === 'bind' ? call : null]);
  const created = await action('create');
  assert.equal(created.status, 'ok');
  assert.equal((await action('bind', (await action('reserve')).reservation)).status, 'bound');
  const time = Date.now();
  const payload = [{ role: 'assistant', text: 'How did you test the queue?', ms: time - 1 }, { role: 'user', text: answer, ms: time }];
  assert.equal((await cell(admin, "select public.voice_event($1,$2,'report',$3,$4) as value",
    [worker, call, time, JSON.stringify(payload)])).status, 'accepted');
  const claim = (await finish(call, 'claim')).claim;
  let modelCalls = 0;
  const model = RunnableLambda.from(() => { modelCalls++; throw error; });
  const failed = await runDurableObservation({ call, claim }, { storage, model, ...draftOptions });
  assert.equal(failed.status, 'failed');
  assert.equal(failed.diagnostics.dispatchCount, 1);
  assert.equal(modelCalls, 1);
  assert.equal((await finish(call, 'fail_draft', claim)).status, 'failed');
  return { interview, attempt: created.attempt.id, invitation: invite.id, call };
}

try {
  await admin.query("update recruiter_private.voice_worker set token_hash=sha256(convert_to($1,'UTF8'))", [worker]);
  const legacy = await failedAttempt(new AIError('provider', { kind: 'provider_failure' }));
  const previous = await history(legacy);
  assert.equal((await request(legacy)).status, 'unavailable');
  await admin.query(`insert into agent_checkpoint.observation_recoveries(thread_id,checkpoint_id,legacy_reason)
    select t.thread_id,max(c.checkpoint_id),'provider_reasoning_required'
    from agent_checkpoint.threads t join agent_checkpoint.checkpoints c on c.thread_id=t.thread_id
    where t.attempt_id=$1 group by t.thread_id`, [legacy.attempt]);
  assert.equal((await request(legacy, true, { actor: other })).status, 'denied');
  assert.equal((await request(legacy, true, { token: 'a'.repeat(64) })).status, 'denied');
  await assert.rejects(request(legacy, true, { role: 'anon' }), { code: '42501' });
  assert.deepEqual(await request(legacy, false), { status: 'ready', needsModel: true });
  assert.equal(await ledger(legacy), 1);

  const competing = await Promise.all([request(legacy), request(legacy)]);
  assert.deepEqual(competing.map(x => x.status).sort(), ['busy', 'reserved']);
  const lease = competing.find(x => x.status === 'reserved');
  assert.equal(await ledger(legacy), 1);
  // An abandoned lease may be renewed by the same owner. The ordinary candidate finalizer cannot claim it.
  await admin.query("update public.voice_attempts set claim_until=clock_timestamp()-interval '1 second' where id=$1", [legacy.attempt]);
  assert.equal((await finish(legacy.call, 'claim')).status, 'waiting');
  const renewed = await request(legacy);
  assert.equal(renewed.status, 'reserved');
  assert.notEqual(renewed.claim, lease.claim);

  const recovered = await queueObservationReview({ call: renewed.call, claim: renewed.claim }, renewed.turns, {
    storage, draft: { ...draftOptions, model: createOfflineModel('observations'),
      recovery: { checkpointId: renewed.checkpointId, legacy: renewed.legacy } },
  });
  assert.deepEqual(recovered, { status: 'pending', modelDispatches: 2 });
  assert.equal((await finish(legacy.call, 'release', renewed.claim)).status, 'retry');
  assert.equal((await request(legacy)).status, 'review_exists');
  assert.equal(await ledger(legacy), 2);
  const latest = await history(legacy);
  assert.ok(Object.keys(latest).length > Object.keys(previous).length);
  for (const [id, original] of Object.entries(previous)) assert.deepEqual(latest[id], original);

  const [review] = await recruiter(owner, 'select public.list_observation_reviews($1) as value', [legacy.interview]);
  assert.equal(review.status, 'pending');
  const saved = await recruiter(owner, 'select public.read_observation_review($1,$2) as value', [legacy.interview, review.id]);
  assert.equal(saved.draft.observations[0].quote, answer);
  const published = () => cell(admin, 'select count(*)::int as value from public.interview_results where voice_attempt_id=$1', [legacy.attempt]);
  assert.equal(await published(), 0);
  const approval = () => recruiter(owner, "select public.decide_observation_review($1,$2,$3,$4,'approve',null,null) as value",
    [legacy.interview, review.id, saved.version, saved.fingerprint]);
  const receipt = await approval();
  assert.equal(receipt.status, 'recorded');
  assert.deepEqual(await runObservationReview({ reviewId: review.id, resumeKey: receipt.resumeKey }, { storage }),
    { status: 'approved', dispatches: 2 });
  assert.equal((await approval()).status, 'approved');
  assert.equal(await published(), 1);

  const limited = await failedAttempt(new AIError('provider', { kind: 'provider_rate_limited', retryDelaySeconds: 90 }));
  const blocked = await request(limited);
  assert.equal(blocked.status, 'cooldown');
  assert.ok(Date.parse(blocked.retryAt) - Date.now() > 75_000);
  assert.equal(await ledger(limited), 1);
  const busy = await failedAttempt(new AIError('provider', { kind: 'provider_unavailable' }));
  await admin.query(`update agent_checkpoint.checkpoints c
    set checkpoint=jsonb_set(checkpoint,'{ts}',to_jsonb((clock_timestamp()-interval '1 minute')::text))
    from agent_checkpoint.threads t where t.thread_id=c.thread_id and t.attempt_id=$1`, [busy.attempt]);
  const moved = await request(busy);
  assert.equal(moved.status, 'reserved');
  const resume = (id) => queueObservationReview({ call: moved.call, claim: moved.claim }, moved.turns, {
    storage, draft: { modelId: id, recruiterControlled: true, model: createOfflineModel('observations'),
      recovery: { checkpointId: moved.checkpointId, legacy: moved.legacy } },
  });
  await assert.rejects(resume('openai/gpt-5.4-mini'), { code: 'invalid_checkpoint' });
  assert.equal(await ledger(busy), 1);
  assert.deepEqual(await resume(localObservationModelId), { status: 'pending', modelDispatches: 2 });
  const permanent = await failedAttempt(new AIError('invalid_output'));
  assert.equal((await request(permanent)).status, 'unavailable');
  assert.equal(await ledger(permanent), 1);
  console.log('Observation recovery passed owner checks, the 429 cooldown, checkpoint history, the two-dispatch ledger and single approved publication.');
} finally {
  await runtime.end();
  await admin.end();
}
