import { createClient } from '@supabase/supabase-js';
import { demoActive } from '@/lib/offline';
import { createOfflineSupabase } from './offlineSupabase';

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

export const googleAvailable = Boolean(url && key);

export const supabase = demoActive
  ? createOfflineSupabase(() => typeof window === 'undefined' ? null : window.localStorage)
  : googleAvailable ? createClient(url, key) : null;

export function signInDemo() {
  return createOfflineSupabase(() => window.localStorage).auth.signInWithOAuth();
}

// A demo visitor has the sample client loaded, so Google sign-in needs its own.
export function signInGoogle() {
  return (demoActive ? createClient(url, key) : supabase).auth.signInWithOAuth({
    provider: 'google', options: { redirectTo: `${window.location.origin}/auth` },
  });
}

export async function recruiterHeaders() {
  if (demoActive) return {};
  const { data } = await supabase?.auth.getSession() ?? {};
  if (!data?.session?.access_token) throw new Error('Sign in to continue.');
  return { Authorization: `Bearer ${data.session.access_token}` };
}
