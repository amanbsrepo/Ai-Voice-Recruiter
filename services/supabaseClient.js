import { createClient } from '@supabase/supabase-js';
import { offlineMode } from '@/lib/offline';
import { createOfflineSupabase } from './offlineSupabase';

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

export const supabase = offlineMode
  ? createOfflineSupabase(() => typeof window === 'undefined' ? null : window.localStorage)
  : url && key ? createClient(url, key) : null;

export async function recruiterHeaders() {
  if (offlineMode) return {};
  const { data } = await supabase?.auth.getSession() ?? {};
  if (!data?.session?.access_token) throw new Error('Sign in to continue.');
  return { Authorization: `Bearer ${data.session.access_token}` };
}
