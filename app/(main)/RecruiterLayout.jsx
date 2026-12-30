'use client';

import Link from 'next/link';
import { useUser } from '@/app/provider';
import { supabase } from '@/services/supabaseClient';
import DashboardProvider from './provider';

export default function DashboardLayout({ children }) {
  const { user, loading, error } = useUser();

  if (loading) return <p className='p-10' role='status'>Checking your sign-in…</p>;
  if (!user) {
    return (
      <div className='p-10'>
        <p>{error || (supabase ? 'Sign in to access the recruiter dashboard.' : 'Configure Supabase or use offline development mode.')}</p>
        {supabase && <Link className='underline' href='/auth'>Sign in</Link>}
      </div>
    );
  }

  return (
    <div className='bg-secondary'>
      <DashboardProvider>
        <div className='p-10'>
          {error && <p role='status'>{error}</p>}
          {children}
        </div>
      </DashboardProvider>
    </div>
  );
}
