'use client';

import Link from 'next/link';
import { useDemo, useUser } from '@/app/provider';
import { googleAvailable } from '@/services/supabaseClient';
import DashboardProvider from './provider';

export default function DashboardLayout({ children }) {
  const { user, loading, error } = useUser();
  const demo = useDemo();

  if (loading) return <p className='p-10' role='status'>Checking your sign-in…</p>;
  if (!user) {
    return (
      <div className='p-10'>
        <p>{error || (googleAvailable || demo ? 'Sign in to access the recruiter dashboard.' : 'Configure Supabase or use offline development mode.')}</p>
        {(googleAvailable || demo) && <Link className='underline' href='/auth'>Sign in</Link>}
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
