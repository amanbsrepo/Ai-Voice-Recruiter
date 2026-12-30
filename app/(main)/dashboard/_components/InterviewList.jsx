'use client';

import { useCallback, useEffect, useState } from 'react';
import { Video } from 'lucide-react';
import Link from 'next/link';
import { listInterviews } from '@/services/recruiterInterviews';
import { useUser } from '@/app/provider';
import { Button } from '@/components/ui/button';
import InterviewCard from './InterviewCard';

export default function InterviewList({ title, limit, showReports = false }) {
  const { user } = useUser();
  const email = user?.email;
  const [rows, setRows] = useState([]);
  const [status, setStatus] = useState('loading');
  const [version, setVersion] = useState(0);
  const refresh = useCallback(() => {
    setStatus('loading');
    setVersion((value) => value + 1);
  }, []);

  useEffect(() => {
    if (!email) return;
    let current = true;
    const timer = setTimeout(async () => {
      try {
        const data = await listInterviews(email, limit);
        if (current) {
          setRows(data ?? []);
          setStatus('ready');
        }
      } catch {
        if (current) setStatus('error');
      }
    }, 0);
    return () => { current = false; clearTimeout(timer); };
  }, [email, limit, version]);

  return (
    <section className='my-5'>
      <h2 className='mb-4 text-xl font-bold'>{title}</h2>
      {status === 'loading' && <p role='status'>Loading interviews…</p>}
      {status === 'error' && <div className='flex items-center gap-3'><p role='alert'>Could not load interviews.</p><Button variant='outline' onClick={refresh}>Retry</Button></div>}
      {status === 'ready' && (rows.length ? (
        <div className='grid gap-5 lg:grid-cols-2'>
          {rows.map((interview) => <InterviewCard key={interview.interview_id} interview={interview} viewDetail={showReports} onDelete={refresh} />)}
        </div>
      ) : (
        <div className='flex flex-col items-center gap-3 rounded-xl border bg-white p-5 text-center text-gray-500'>
          <Video className='h-10 w-10 text-primary' />
          <p>No interviews created yet.</p>
          <Button asChild><Link href='/dashboard/create-interview'>Create New Interview</Link></Button>
        </div>
      ))}
    </section>
  );
}
