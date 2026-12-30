import assert from 'node:assert/strict';
import test from 'node:test';
import { RunnableLambda } from '@langchain/core/runnables';
import { AIError } from '../lib/ai.js';
import { createWorkflowChain } from '../lib/ai/chains.js';
import { localCheckpointOptions } from '../lib/agents/checkpointStorage.js';
import { durableObservationsEnabled } from '../lib/agents/durableObservations.js';

test('checkpoint database configuration limits the runtime to a credentialed dedicated loopback role', () => {
  const allowed = 'postgresql://voice_checkpoint_runtime:synthetic@127.0.0.1:56322/postgres';
  const options = localCheckpointOptions(allowed);
  assert.equal(options.port, 56322);
  assert.equal(options.user, 'voice_checkpoint_runtime');
  assert.equal(options.max, 4);
  for (const uri of [
    allowed.replace('127.0.0.1','example.test'), allowed + '?host=example.test',
    allowed.replace(':synthetic',''), allowed.replace('voice_checkpoint_runtime','postgres'),
  ]) assert.throws(() => localCheckpointOptions(uri), { code: 'configuration' });
  assert.throws(() => localCheckpointOptions(allowed, { admin: true }), { code: 'configuration' });
});

test('durable observations require explicit consent to run the local Phase 5 and Phase 6 pilots', () => {
  const env = { NODE_ENV: 'development', VOICE_PHASE5_LOCAL: 'true', VOICE_PHASE6_LOCAL: 'true',
    NEXT_PUBLIC_SUPABASE_URL: 'http://127.0.0.1:56321' };
  assert.equal(durableObservationsEnabled(env), true);
  for (const config of [
    { NODE_ENV: 'production' }, { VOICE_PHASE5_LOCAL: 'false' }, { VOICE_PHASE6_LOCAL: 'false' },
    { NEXT_PUBLIC_PHASE1A_OFFLINE: 'true' }, { NEXT_PUBLIC_SUPABASE_URL: 'https://example.test' },
  ]) assert.equal(durableObservationsEnabled({ ...env, ...config }), false);
});

test('a single-dispatch chain awaits persistent budget reservation and delegates retries to the graph', async () => {
  const turns = [{ role: 'user', text: 'This is a synthetic candidate answer.' }];
  let reserved = false;
  let modelCalls = 0;
  const model = RunnableLambda.from(() => {
    assert.equal(reserved, true);
    modelCalls++;
    throw new AIError('provider', { retry: true });
  });
  const first = createWorkflowChain('observations', {
    model, singleAttempt: 1, async beforeDispatch() {
      await Promise.resolve();
      reserved = true;
    },
  });
  await assert.rejects(() => first.invoke(turns), { code: 'provider' });
  assert.equal(modelCalls, 1);
  const denied = createWorkflowChain('observations', {
    model, singleAttempt: 2, async beforeDispatch() { throw new AIError('dispatch_budget'); },
  });
  await assert.rejects(() => denied.invoke(turns), { code: 'dispatch_budget' });
  assert.equal(modelCalls, 1);
});
