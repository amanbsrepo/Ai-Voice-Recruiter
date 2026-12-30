import pg from 'pg';
import { PostgresSaver } from '@langchain/langgraph-checkpoint-postgres';
import { z } from 'zod';
import { readFileSync } from 'node:fs';
import { liveVoiceEnabled, stagingRef } from '../voice/liveConfig.js';

const schema = 'agent_checkpoint';
const runtimeRole = 'voice_checkpoint_runtime';

export class CheckpointError extends Error {
  constructor(code) {
    super('The observation checkpoint could not be used.');
    this.name = 'CheckpointError';
    this.code = code;
  }
}

export function localCheckpointOptions(value, { admin = false } = {}) {
  try {
    const url = new URL(value);
    const user = decodeURIComponent(url.username);
    if (url.protocol !== 'postgresql:' || url.hostname !== '127.0.0.1' || !url.port ||
      url.search || url.hash || !/^\/[A-Za-z_][A-Za-z0-9_]*$/.test(url.pathname) ||
      !user || !url.password || (admin ? user === runtimeRole : user !== runtimeRole)) throw new Error();
    return {
      host: url.hostname, port: Number(url.port), database: url.pathname.slice(1), user,
      password: decodeURIComponent(url.password), ssl: false, max: 4,
      idleTimeoutMillis: 10_000, connectionTimeoutMillis: 3000, statement_timeout: 4000,
    };
  } catch {
    throw new CheckpointError('configuration');
  }
}

export function liveCheckpointOptions(env, { admin = false } = {}) {
  try {
    if (!liveVoiceEnabled(env)) throw new Error();
    const url = new URL(admin ? env.VOICE_STAGE5_SETUP_DATABASE_URL : env.VOICE_STAGE5_DATABASE_URL);
    const role = admin ? 'postgres' : runtimeRole;
    const direct = url.hostname === `db.${stagingRef}.supabase.co`;
    const session = url.hostname === env.VOICE_STAGE5_DB_POOLER_HOST &&
      /^[a-z0-9-]+\.pooler\.supabase\.com$/.test(url.hostname);
    const user = decodeURIComponent(url.username);
    if (url.protocol !== 'postgresql:' || url.port !== '5432' || url.pathname !== '/postgres' ||
        url.search || url.hash || !url.password ||
        !(direct && user === role || session && user === `${role}.${stagingRef}`)) throw new Error();
    return {
      host: url.hostname, port: 5432, database: 'postgres', user, password: decodeURIComponent(url.password),
      ssl: { ca: readFileSync(env.VOICE_STAGE5_DB_CA_FILE, 'utf8'), rejectUnauthorized: true },
      max: 2, idleTimeoutMillis: 10000, connectionTimeoutMillis: 3000, statement_timeout: 4000,
    };
  } catch {
    throw new CheckpointError('configuration');
  }
}

export async function setupCheckpointStorage(pool, attachPolicies) {
  await new PostgresSaver(pool, undefined, { schema }).setup();
  await pool.query(attachPolicies);
}

// PostgresSaver opens short transactions for writes. Serialize its borrows on the same
// checked-out connection so the claim stays scoped and concurrent transactions cannot interleave.
function scopedSession(client) {
  let sequence = Promise.resolve();
  let closed = false;
  const query = client.query.bind(client);
  async function connect() {
    if (closed) throw new CheckpointError('checkpoint_unavailable');
    const previous = sequence;
    let release;
    sequence = new Promise((resolve) => { release = resolve; });
    await previous;
    return { query, release };
  }
  return {
    connect,
    async query(...args) {
      const slot = await connect();
      try {
        return await query(...args);
      } finally {
        slot.release();
      }
    },
    async drain() {
      closed = true;
      await sequence;
    },
  };
}

class ObservationPostgresSaver extends PostgresSaver {
  constructor(session, metric) {
    super(session, undefined, { schema });
    this.metric = metric;
  }

  async measure(name, action) {
    const start = performance.now();
    try {
      return await action();
    } catch {
      throw new CheckpointError('checkpoint_unavailable');
    } finally {
      this.metric?.(name, performance.now() - start);
    }
  }

  getTuple(config) { return this.measure('restore', () => super.getTuple(config)); }
  put(...args) { return this.measure('write', () => super.put(...args)); }
  putWrites(...args) { return this.measure('pending_write', () => super.putWrites(...args)); }
}

const bindingSchema = z.object({
  status: z.literal('ok'),
  threadId: z.string().regex(/^observation:v1:[0-9a-f-]{36}$/),
  attemptId: z.string().uuid(),
  digest: z.string().regex(/^[a-f0-9]{64}$/),
}).strict();

export function createCheckpointStorage(pool, { onMetric } = {}) {
  async function withSession(work) {
    let client;
    let session;
    try {
      client = await pool.connect();
      session = scopedSession(client);
      return await work(client, session);
    } catch (error) {
      if (error instanceof CheckpointError) throw error;
      throw new CheckpointError('checkpoint_unavailable');
    } finally {
      if (client) {
        try {
          await session?.drain();
          await client.query(`reset voice_agent.thread; reset voice_agent.claim;
            reset voice_review.thread; reset voice_review.resume; reset voice_review.claim; select pg_advisory_unlock_all()`);
          client.release();
        } catch (error) {
          client.release(error);
        }
      }
    }
  }

  async function lock(client, threadId) {
    const { rows: [{ locked }] } = await client.query(
      'select pg_try_advisory_lock(hashtextextended($1,0)) as locked', [threadId],
    );
    if (!locked) throw new CheckpointError('busy');
  }

  return {
    withAttempt({ call, claim }, work) {
      return withSession(async (client, session) => {
        const opened = (await client.query(
          'select agent_checkpoint.open_thread($1,$2) as value', [call, claim],
        )).rows[0].value;
        if (opened.status === 'denied' || opened.status === 'stale_source') throw new CheckpointError(opened.status);
        const binding = bindingSchema.parse(opened);
        const { threadId } = binding;
        await lock(client, threadId);
        await client.query("select set_config('voice_agent.thread',$1,false),set_config('voice_agent.claim',$2,false)", [threadId, claim]);
        async function run(sql, args = []) {
          try {
            const result = await session.query(sql, [threadId, ...args]);
            return result.rows[0].value;
          } catch {
            throw new CheckpointError('checkpoint_unavailable');
          }
        }
        return work({
          binding,
          saver: new ObservationPostgresSaver(session, onMetric),
          async load() {
            const source = await run('select agent_checkpoint.read_source($1) as value');
            if (source.status !== 'ok') throw new CheckpointError(source.status === 'stale_source' ? 'stale_source' : 'denied');
            return source;
          },
          reserve: () => run('select agent_checkpoint.reserve_dispatch($1) as value'),
          terminal: (status) => run('select agent_checkpoint.record_terminal($1,$2) as value', [status]),
        });
      });
    },
    prepareReview({ call, claim }, references) {
      return withSession(async (client) => (await client.query(
        'select agent_checkpoint.prepare_review($1,$2,$3::jsonb) as value',
        [call, claim, references ? JSON.stringify(references) : null],
      )).rows[0].value);
    },
    withReview({ reviewId, resumeKey = null, claim = null }, work) {
      return withSession(async (client, session) => {
        const open = async () => {
          const { rows: [{ value }] } = await client.query(
            'select agent_checkpoint.open_review($1,$2,$3) as value', [reviewId, resumeKey, claim],
          );
          if (!['preparing','pending'].includes(value.status)) throw new CheckpointError(value.status);
          return value;
        };
        const first = await open();
        if (!/^observation:v2:[a-f0-9-]{36}$/.test(first.threadId)) throw new CheckpointError('invalid_checkpoint');
        await lock(client, first.threadId);
        const binding = await open();
        return work({
          binding,
          saver: new ObservationPostgresSaver(session, onMetric),
          async apply(decision = null) {
            const { rows: [{ value }] } = await session.query(
              'select agent_checkpoint.apply_review($1,$2) as value', [reviewId, decision],
            );
            if (!['pending','approved','discarded'].includes(value)) throw new CheckpointError(value);
            return value;
          },
        });
      });
    },
  };
}

let runtimeStorage;

export function checkpointRuntime() {
  if (!runtimeStorage) {
    const options = liveVoiceEnabled() ? liveCheckpointOptions(process.env) :
      localCheckpointOptions(process.env.VOICE_PHASE6_DATABASE_URL);
    const pool = new pg.Pool(options);
    // Driver idle errors may contain connection details.
    pool.on('error', () => {});
    runtimeStorage = createCheckpointStorage(pool);
  }
  return runtimeStorage;
}
