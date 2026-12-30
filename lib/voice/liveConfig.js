export const stagingRef = 'tfmodrnwfzpunaduxurt';

export function liveVoiceEnabled(env = process.env) {
  return env.NODE_ENV === 'development' && env.VOICE_STAGE5_LIVE === 'true' &&
    env.NEXT_PUBLIC_SUPABASE_URL === `https://${stagingRef}.supabase.co` &&
    env.NEXT_PUBLIC_PHASE1A_OFFLINE !== 'true' && env.VOICE_PHASE5_LOCAL !== 'true' &&
    env.VOICE_PHASE6_LOCAL !== 'true' && env.VOICE_PHASE7_LOCAL !== 'true' &&
    env.VOICE_STAGE4_LIVE_TEST !== 'true';
}
