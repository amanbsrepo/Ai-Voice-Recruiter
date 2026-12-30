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
        {outcome === 'saved' ? 'Synthetic observations were saved in this browser for the demo recruiter.' :
          outcome === 'unsaved' ? 'The demo observations could not be saved.' :
          outcome === 'ended' ? 'Your call has ended. Observation submission is currently unavailable.' :
          'This tab has no completed interview to display.'}
      </p>
      <Link className='mt-5 inline-block underline' href={`/interview/${interview_id}`}>Back to interview link</Link>
    </main>
  );
}
