'use client';

import { UserDetailContext } from '@/context/UserDetailContext';
import { supabase } from '@/services/supabaseClient';
import { offlineMode } from '@/lib/offline';
import { useContext, useEffect, useState } from 'react';

export default function AppProvider({ children }) {
  const [state, setState] = useState({ user: null, loading: Boolean(supabase), error: '' });

  useEffect(() => {
    if (!supabase) return;
    let version = 0;
    let scheduled;
    let request;
    let loadedToken;

    async function loadUser() {
      const current = ++version;
      request?.abort();
      const controller = new AbortController();
      request = controller;
      try {
        if (!offlineMode) {
          const { data, error } = await supabase.auth.getSession();
          if (controller.signal.aborted) return;
          if (error) throw error;
          const token = data?.session?.access_token;
          if (!token) {
            if (current === version) setState({ user: null, loading: false, error: '' });
            return;
          }
          if (token === loadedToken) return;
          const response = await fetch('/api/recruiter/session', {
            method: 'POST', headers: { Authorization: `Bearer ${token}` }, signal: controller.signal,
          });
          if (response.status === 403) {
            const { error: reason } = await response.json();
            if (current === version) setState({ user: null, loading: false, error: reason });
            return;
          }
          if (!response.ok) throw new Error();
          const result = await response.json();
          if (current === version) {
            loadedToken = token;
            setState({
              user: result.user, loading: false,
              error: result.profileSaved ? '' : 'Could not save your profile.',
            });
          }
          return;
        }

        const { data, error } = await supabase.auth.getUser();
        if (error && error.name !== 'AuthSessionMissingError') throw error;
        const authUser = data?.user;
        if (!authUser?.id || !authUser.email) {
          if (current === version) setState({ user: null, loading: false, error: '' });
          return;
        }

        const metadata = authUser.user_metadata ?? {};
        const profile = {
          email: authUser.email,
          name: metadata.name || metadata.full_name || metadata.user_name || metadata.given_name || null,
          picture: metadata.picture || metadata.avatar_url || null,
        };
        const existing = await supabase.from('Users').select('email').eq('email', profile.email).maybeSingle();
        if (current !== version) return;
        if (existing.error || (!existing.data &&
          (await supabase.from('Users').upsert(profile, { onConflict: 'email', ignoreDuplicates: true })).error)) {
          if (current === version) setState({ user: { ...profile, id: authUser.id }, loading: false, error: 'Could not save your profile.' });
          return;
        }
        if (current === version) setState({ user: { ...profile, id: authUser.id }, loading: false, error: '' });
      } catch {
        if (current === version) setState({ user: null, loading: false, error: 'Could not verify your sign-in.' });
      }
    }

    void loadUser();
    const { data } = supabase.auth.onAuthStateChange((event) => {
      if (event === 'INITIAL_SESSION') return;
      version++;
      clearTimeout(scheduled);
      if (event === 'SIGNED_OUT') {
        request?.abort();
        loadedToken = null;
        setState({ user: null, loading: false, error: '' });
      } else scheduled = setTimeout(loadUser, 0);
    });

    return () => {
      version++;
      clearTimeout(scheduled);
      request?.abort();
      data.subscription.unsubscribe();
    };
  }, []);

  return <UserDetailContext.Provider value={state}>{children}</UserDetailContext.Provider>;
}

export function useUser() {
  return useContext(UserDetailContext);
}
