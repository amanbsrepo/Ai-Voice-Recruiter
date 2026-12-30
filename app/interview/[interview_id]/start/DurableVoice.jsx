'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { Button } from '@/components/ui/button';

const statusText = {
  none: 'Open your interview link to create an attempt.',
  created: 'Ready to start',
  active: 'Interview in progress',
  awaiting_finalization: 'Waiting for transcript finalization',
  completed: 'Interview completed. Draft observations are available to the recruiter.',
  interrupted: 'Interview interrupted. Reopen the interview link to review your attempt status.',
  incomplete: 'Interview incomplete. There is no finalized transcript with sufficient evidence.',
  failed: 'The simulated interview could not start.',
};

export default function DurableVoice({ live = false }) {
  const { interview_id } = useParams();
  const endpoint = `/api/interview/${encodeURIComponent(interview_id)}/attempt`;
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [remaining, setRemaining] = useState(null);
  const version = useRef(0);
  const attempt = data?.attempt;
  const status = attempt?.status ?? data?.status;
  const underReview = status === 'awaiting_finalization' && attempt?.reviewQueued;
  const message = live && status === 'failed' ? 'Interview processing failed.' :
    underReview ? 'Interview ended. Observations are awaiting recruiter review.' :
    status === 'incomplete' && attempt?.reviewRequired ? 'Interview ended. No observation report is available.' : statusText[status];

  const load = useCallback(async (signal) => {
    const request = ++version.current;
    try {
      const response = await fetch(endpoint, { cache: 'no-store', signal });
      const next = await response.json();
      if (!response.ok) throw new Error();
      if (version.current === request) setData(next);
    } catch {
      if (!signal.aborted && version.current === request) setError('Could not restore this interview session.');
    }
  }, [endpoint]);

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  useEffect(() => {
    if ((!live && status !== 'awaiting_finalization') ||
        (live && (!['active', 'awaiting_finalization', 'created'].includes(status) || underReview)) || busy) return;
    const controller = new AbortController();
    const refresh = setInterval(() => void load(controller.signal), 2000);
    return () => { clearInterval(refresh); controller.abort(); };
  }, [status, busy, live, load, underReview]);

  useEffect(() => {
    if (status !== 'active' || !attempt?.startedAt) return;
    const update = () => setRemaining(Math.max(0, attempt.durationSeconds - Math.floor((Date.now() - Date.parse(attempt.startedAt)) / 1000)));
    update();
    const timer = setInterval(update, 1000);
    return () => clearInterval(timer);
  }, [attempt?.durationSeconds, attempt?.startedAt, status]);

  async function act(action, question) {
    if (busy) return;
    ++version.current;
    setBusy(true);
    setError('');
    try {
      const response = await fetch(endpoint, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, ...(question ? { question } : {}) }),
      });
      const next = await response.json();
      if (!response.ok) throw new Error();
      setData(next);
      if (next.actionStatus === 'retry') setError('Drafting did not finish. You can retry finalization.');
    } catch {
      setError('Could not update the interview. Your saved progress is available after refresh.');
    } finally {
      setBusy(false);
    }
  }

  return <main className='mx-auto mt-16 max-w-2xl rounded-xl border bg-white p-8'>
    <h1 className='text-xl font-bold'>{live ? 'Live interview status' : 'Simulated Interview Session'}</h1>
    <p className='mt-3' role='status'>{message || (error ? 'Interview status unavailable' : 'Restoring interview session…')}</p>
    {live && !underReview && ['created', 'active', 'awaiting_finalization'].includes(status) &&
      <Button className='mt-5' disabled={busy} onClick={() => act('finish')}>Check for finalized transcript</Button>}
    {!live && status === 'created' && <Button className='mt-5' disabled={busy} onClick={() => act('start')}>Start simulated call</Button>}
    {!live && status === 'active' && <>
      <p className='mt-5 text-sm text-gray-600'>
        {Math.min(attempt.questionIndex - 1, attempt.totalQuestions)} of {attempt.totalQuestions} topics covered
        {remaining !== null && ` · ${remaining}s remaining`}
      </p>
      {attempt.question && <p className='mt-2 font-semibold'>{attempt.question}</p>}
      {attempt.followUp && <p className='mt-2'>Follow-up question · {attempt.followUp}</p>}
      <div className='mt-5 flex flex-wrap gap-2'>
        {attempt.question && remaining !== 0 && (!attempt.answered
          ? <Button disabled={busy} onClick={() => act('answer', attempt.questionIndex)}>Simulate response</Button>
          : <Button disabled={busy} onClick={() => act('advance', attempt.questionIndex)}>Next topic</Button>)}
        <Button variant='outline' disabled={busy} onClick={() => act('finish')}>End interview</Button>
        <Button variant='outline' disabled={busy} onClick={() => act('interrupt')}>Interrupt simulated call</Button>
      </div>
    </>}
    {status === 'awaiting_finalization' && !underReview && attempt.reportReceived &&
      <Button className='mt-5' disabled={busy} onClick={() => act('finish')}>Finalize observations</Button>}
    {busy && <p className='mt-3 text-sm' role='status'>Updating interview…</p>}
    {error && <p className='mt-3 text-sm text-red-700' role='alert'>{error}</p>}
    <Link className='mt-5 inline-block underline' href={`/interview/${interview_id}`}>Back to interview link</Link>
  </main>;
}
