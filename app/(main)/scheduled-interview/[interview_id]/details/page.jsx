'use client';

import { useEffect, useRef, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { interviewDetails, recruiterRequest } from '@/services/recruiterInterviews';
import { useUser } from '@/app/provider';
import InterviewDetailContainer from '../_components/InterviewDetailContainer';
import CandidateList from '../_components/CandidatList';
import InterviewInvitations from '../../../dashboard/_components/InterviewInvitations';
import ObservationReview from '../_components/ObservationReview';
import { offlineMode } from '@/lib/offline';

export default function InterviewDetail() {
  const { interview_id } = useParams();
  const { user } = useUser();
  const email = user?.email;
  const router = useRouter();
  const roundPending = useRef(false);
  const [roundError, setRoundError] = useState('');
  const [creatingRound, setCreatingRound] = useState(false);

  async function createRound() {
    if (roundPending.current) return;
    roundPending.current = true;
    setCreatingRound(true);
    setRoundError('');
    try {
      const round = await recruiterRequest('/api/create-second-round-interview', {
        method: 'POST', body: { interviewId: interview_id },
      });
      if (!round?.interview_id) throw new Error();
      router.push(`/scheduled-interview/${round.interview_id}/details`);
    } catch {
      setRoundError('Could not open a second round for this interview.');
    } finally {
      roundPending.current = false;
      setCreatingRound(false);
    }
  }
  const [state, setState] = useState({});
  const [reportVersion, setReportVersion] = useState(0);

  useEffect(() => {
    if (!email) return;
    let current = true;
    const timer = setTimeout(async () => {
      try {
        const data = await interviewDetails(interview_id, email);
        if (current) setState({ id: interview_id, email, data });
      } catch {
        if (current) setState({ id: interview_id, email, error: true });
      }
    }, 0);
    return () => { current = false; clearTimeout(timer); };
  }, [interview_id, email, reportVersion]);

  if (state.id !== interview_id || state.email !== email) return <p role='status'>Loading interview details…</p>;
  if (state.error) return <p role='alert'>Could not load this interview.</p>;
  if (!state.data) return <p>Interview not found.</p>;

  return (
    <div className='mt-5 space-y-6'>
      <h2 className='text-2xl font-bold'>Interview Details</h2>
      <InterviewDetailContainer interviewDetail={state.data} />
      {!offlineMode && <section className='space-y-3 rounded-xl border bg-white p-5'>
        <h2 className='font-bold'>Candidate invitations</h2>
        <InterviewInvitations interviewId={interview_id} manage />
      </section>}
      {!offlineMode && !state.data.isSecondRound && <section className='space-y-3 rounded-xl border bg-white p-5'>
        <h2 className='font-bold'>Second round</h2>
        <p className='text-sm'>Copy the approved question plan. Create a new single-use invitation from the second-round page.</p>
        <Button variant='outline' disabled={creatingRound} onClick={createRound}>
          {creatingRound ? 'Opening second round…' : 'Create or open second round'}
        </Button>
        {roundError && <p role='alert' className='text-sm text-red-700'>{roundError}</p>}
      </section>}
      {!offlineMode && <ObservationReview key={interview_id} interviewId={interview_id}
        onPublished={() => setReportVersion((version) => version + 1)} />}
      <CandidateList candidateList={state.data.interview_results ?? []} />
    </div>
  );
}
