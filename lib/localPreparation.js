export function localPreparationEnabled(env = process.env) {
  return env.NODE_ENV === 'development' && env.INTERVIEW_PHASE9_LOCAL_MODEL === 'true' &&
    /^http:\/\/127\.0\.0\.1:[0-9]{1,5}\/?$/.test(env.NEXT_PUBLIC_SUPABASE_URL ?? '');
}
