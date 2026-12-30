'use client';

import { useContext } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { InterviewDataContext } from '@/context/InterviewDataContext';

export default function LegacyCompletion() {
  const { interview_id } = useParams();
  const { interviewInfo } = useContext(InterviewDataContext);
  const outcome = interviewInfo?.interviewId === interview_id ? interviewInfo.outcome : null;

  return (
    <main className='mx-auto mt-16 max-w-xl rounded-xl border bg-white p-8'>
      <h1 className='text-xl font-bold'>{outcome ? 'Interview ended' : 'Interview status unavailable'}</h1>
      <p className='mt-3'>
        {outcome === 'saved' ? 'Your report is ready. It is saved only in this browser.' :
          outcome === 'unsaved' ? 'The demo observations could not be saved.' :
          outcome === 'ended' ? 'Your call has ended. Observation submission is currently unavailable.' :
          'This tab has no completed interview to display.'}
      </p>
      {outcome === 'saved' && <Link className='mr-5 mt-5 inline-block font-medium text-primary underline'
        href={`/scheduled-interview/${interview_id}/details`}>Open the report</Link>}
      <Link className='mt-5 inline-block underline' href={`/interview/${interview_id}`}>Back to interview link</Link>
    </main>
  );
}
