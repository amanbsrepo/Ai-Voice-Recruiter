import { readFileSync } from 'node:fs';
import pg from 'pg';
import { RunnableLambda } from '@langchain/core/runnables';
import { AIError } from '../lib/ai.js';
import { createCheckpointStorage } from '../lib/agents/checkpointStorage.js';
import { runDurableObservation } from '../lib/agents/durableObservations.js';

const socket = process.argv[2];
if (!/^\/tmp\/voice-phase1b-pg\.[A-Za-z0-9]+\/socket$/.test(socket)) throw new Error('Expected a private fixture socket.');
const { scope, pauseAfter, transient } = JSON.parse(readFileSync(0, 'utf8'));
const pool = new pg.Pool({ host: socket, user: 'voice_checkpoint_runtime', database: 'postgres' });
const stages = [];
const metrics = [];
try {
  const storage = createCheckpointStorage(pool, { onMetric: (name, ms) => metrics.push([name, ms]) });
  const outcome = await runDurableObservation(scope, {
    storage, pauseAfter, onStage: (stage) => stages.push(stage),
    ...(transient ? { model: RunnableLambda.from(() => {
      throw new AIError('provider', { kind: 'provider_timeout', retry: true });
    }) } : {}),
  });
  console.log(JSON.stringify({
    pid: process.pid, status: outcome.status, dispatches: outcome.diagnostics.dispatchCount, stages, metrics,
    quoteVerified: outcome.value?.observations[0]?.quote === 'SYNTHETIC_CHECKPOINT_SOURCE verified a staging queue.',
  }));
} finally {
  await pool.end();
}
