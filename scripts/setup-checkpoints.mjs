import { readFile } from 'node:fs/promises';
import pg from 'pg';
import { liveCheckpointOptions, localCheckpointOptions, setupCheckpointStorage } from '../lib/agents/checkpointStorage.js';

try {
  const staging = process.env.VOICE_STAGE5_SETUP_APPROVED === 'true';
  const options = staging ? liveCheckpointOptions(process.env, { admin: true }) :
    localCheckpointOptions(process.env.VOICE_PHASE6_SETUP_DATABASE_URL, { admin: true });
  const pool = new pg.Pool(options);
  try {
    const sql = await readFile(new URL('../supabase/checkpoint-storage-v1.sql', import.meta.url), 'utf8');
    await setupCheckpointStorage(pool, sql);
    console.log('Installed official checkpoint tables and private access policies.');
  } finally {
    await pool.end();
  }
} catch {
  console.error('Checkpoint setup failed. Check the authorized setup connection and application migrations.');
  process.exitCode = 1;
}
