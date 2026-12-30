import assert from 'node:assert/strict';
import test from 'node:test';
import { decisionInput, observationReviewEnabled } from '../lib/agents/observationReview.js';

test('Phase 7 is explicit, synthetic, and disabled in production', () => {
  const env = { NODE_ENV:'development', VOICE_PHASE5_LOCAL:'true', VOICE_PHASE6_LOCAL:'true', VOICE_PHASE7_LOCAL:'true',
    NEXT_PUBLIC_SUPABASE_URL:'http://127.0.0.1:56321' };
  assert.equal(observationReviewEnabled(env),true);
  for (const change of [
    { NODE_ENV:'production' }, { VOICE_PHASE7_LOCAL:'false' }, { VOICE_PHASE6_LOCAL:'false' },
    { NEXT_PUBLIC_PHASE1A_OFFLINE:'true' }, { NEXT_PUBLIC_SUPABASE_URL:'https://example.test' },
  ]) assert.equal(observationReviewEnabled({ ...env,...change }),false);
});

test('approval inputs bind an exact draft and reject arbitrary reviewer, thread, report, and revision fields', () => {
  const approve = { action:'approve',version:1,fingerprint:'a'.repeat(64) };
  assert.equal(decisionInput.safeParse(approve).success,true);
  for (const change of [
    { threadId:'foreign' }, { recruiterId:'foreign' }, { observations:[] }, { fingerprint:'invalid' },
    { action:'revise' }, { version:4 }, { note:'x'.repeat(401) }, { action:'resume',note:'change a recorded note' },
  ]) assert.equal(decisionInput.safeParse({ ...approve,...change }).success,false);
});
