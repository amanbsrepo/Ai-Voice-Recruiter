import { readFileSync } from 'node:fs';
import pg from 'pg';
import { CheckpointError, createCheckpointStorage } from '../lib/agents/checkpointStorage.js';
import { queueObservationReview, runObservationReview } from '../lib/agents/observationReview.js';

const socket = process.argv[2];
if (!/^\/tmp\/voice-phase1b-pg\.[A-Za-z0-9]+\/socket$/.test(socket)) throw new Error('Expected a private fixture socket.');
const job = JSON.parse(readFileSync(0, 'utf8'));
const pool = new pg.Pool({ host: socket, user: 'voice_checkpoint_runtime', database: 'postgres' });
const samples = [];
const storage = createCheckpointStorage(pool, { onMetric: (name, ms) => samples.push([name, ms]) });
const stages = [];
const start = performance.now();
try {
  let result;
  if (job.scope.claim) {
    result = await queueObservationReview(job.scope, job.turns, { storage });
  } else {
    if (job.failBeforeApply) {
      const withReview = storage.withReview;
      storage.withReview = (scope, work) => withReview(scope, (thread) => work({ ...thread, apply() {
        throw new CheckpointError('synthetic_lost_after_resume');
      } }));
    }
    result = await runObservationReview(job.scope, { storage, onStage: (stage) => stages.push(stage) });
  }
  console.log(JSON.stringify({ pid: process.pid, result, samples, stages, ms: performance.now() - start }));
} catch (error) {
  if (!(error instanceof CheckpointError)) throw error;
  console.log(JSON.stringify({ pid: process.pid, failure: error.code, samples, stages }));
} finally {
  await pool.end();
}
