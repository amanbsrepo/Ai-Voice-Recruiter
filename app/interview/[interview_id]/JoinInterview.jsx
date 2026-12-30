'use client';

import { useContext, useEffect, useRef, useState } from 'react';
import Image from 'next/image';
import { Clock, Info, Loader2Icon, Video } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { useParams, useRouter } from 'next/navigation';
import { InterviewDataContext } from '@/context/InterviewDataContext';
import { supabase } from '@/services/supabaseClient';
import { candidateInterview } from '@/lib/interviews';
import { useDemo } from '@/app/provider';
import { offlineMode, setDemoSession } from '@/lib/offline';

export default function JoinInterview({ durable = false, live = false }) {
  const demo = useDemo();
  const { interview_id } = useParams();
  const router = useRouter();
  const { setInterviewInfo } = useContext(InterviewDataContext);
  const [interview, setInterview] = useState(null);
  const [name, setName] = useState('');
  const [consent, setConsent] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [joinError, setJoinError] = useState('');
  const [token, setToken] = useState('');
  const redemption = useRef(null);
  const endpoint = `/api/interview/${encodeURIComponent(interview_id)}`;

  useEffect(() => {
    const controller = new AbortController();

    function readInvitation() {
      if (offlineMode) return false;
      const fragment = new URLSearchParams(window.location.hash.slice(1));
      if (!fragment.has('invite')) return false;
      // A real invitation always leaves the demo.
      if (demo) {
        setDemoSession(false);
        window.location.reload();
        return true;
      }

      window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search);
      redemption.current?.abort();
      const invitation = fragment.get('invite');
      const valid = Boolean(invitation && /^[a-f0-9]{64}$/.test(invitation));
      setInterview(null);
      setLoading(false);
      setToken(valid ? invitation : '');
      setError(valid ? '' : 'This invitation link is invalid.');
      return true;
    }

    function onHashChange() {
      if (readInvitation()) controller.abort();
    }

    const timer = setTimeout(async () => {
      if (controller.signal.aborted || readInvitation()) return;

      setLoading(true);
      setError('');
      setInterview(null);
      try {
        let details;
        if (demo) {
          const { data } = await supabase.from('interviews').select('*').eq('interview_id', interview_id).maybeSingle();
          if (!data) throw new Error('Interview not found in this browser.');
          details = candidateInterview(data);
          if (!details) throw new Error('This interview link has expired.');
        } else {
          const response = await fetch(endpoint, { signal: controller.signal, cache: 'no-store' });
          const data = await response.json();
          if (!response.ok) throw new Error(data.error || 'Could not load this interview.');
          details = data;
        }
        if (!controller.signal.aborted) setInterview(details);
      } catch (failure) {
        if (!controller.signal.aborted) setError(failure instanceof TypeError ? 'Could not reach the interview service.' : failure.message);
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }, 0);
    window.addEventListener('hashchange', onHashChange);
    return () => {
      clearTimeout(timer);
      controller.abort();
      redemption.current?.abort();
      window.removeEventListener('hashchange', onHashChange);
    };
  }, [interview_id, endpoint, demo]);

  async function redeem() {
    if (!token || loading) return;
    const presented = token;
    redemption.current?.abort();
    const controller = new AbortController();
    redemption.current = controller;
    setToken('');
    setError('');
    setLoading(true);
    try {
      const response = await fetch(endpoint, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: presented }), cache: 'no-store', signal: controller.signal,
      });
      const data = await response.json();
      if (controller.signal.aborted) return;
      if (response.status === 409) {
        const existing = await fetch(endpoint, { cache: 'no-store', signal: controller.signal });
        if (existing.ok) {
          const details = await existing.json();
          if (!controller.signal.aborted) setInterview(details);
          return;
        }
      }
      if (!response.ok) {
        setError(data.error || 'Could not redeem this invitation.');
        if (response.status >= 500) setToken(presented);
        return;
      }
      setInterview(data);
    } catch {
      if (!controller.signal.aborted) {
        setError('Could not reach the invitation service. Try again or reload this page to check your session.');
        setToken(presented);
      }
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }

  async function join() {
    if (!interview || loading || (!durable && !name.trim()) || !consent) return;
    if (durable) {
      setLoading(true);
      setJoinError('');
      try {
        const response = await fetch(endpoint + '/attempt', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'create', consent: true }),
        });
        if (!response.ok) throw new Error();
      } catch {
        setJoinError('Could not open the interview attempt. Check your invitation and try again.');
        return;
      } finally {
        setLoading(false);
      }
    } else {
      setInterviewInfo({ interviewId: interview_id, attemptId: crypto.randomUUID(), name: name.trim(), interview });
    }
    router.push(`/interview/${interview_id}/start`);
  }

  return (
    <div className='px-10 md:px-28 lg:px-48 xl:px-64 mt-16'>
      <div className='mb-20 flex flex-col items-center gap-3 rounded-lg border bg-white p-7 lg:px-38 xl:px-52'>
        <Image src='/logo1.png' alt='Logo' width={200} height={200} className='h-auto w-[140px]' />
        <h2 className='font-bold'>AI-Powered Interview Platform</h2>
        <Image priority src='/interview.png' alt='' width={600} height={600} className='my-6 h-auto w-[350px] rounded-lg' />
        {loading ? <p role='status'><Loader2Icon className='inline animate-spin' /> Loading interview…</p> :
          token ? (
            <>
              <p>Redeem this single-use invitation in the browser you will use for the interview.</p>
              {error && <p role='alert' className='text-red-700'>{error}</p>}
              <Button onClick={redeem}>Redeem invitation</Button>
            </>
          ) : error ? <p role='alert' className='text-red-700'>{error}</p> : interview ? (
            <>
              <h2 className='text-xl font-bold'>{interview?.jobPosition}</h2>
              <p className='flex gap-2 text-gray-600'><Clock />{interview?.duration}</p>
              {!durable && <label className='w-full'>Your name
                <Input value={name} maxLength={100} onChange={(event) => setName(event.target.value)} />
              </label>}
              <div className='flex gap-4 rounded-xl bg-blue-100 p-3'>
                <Info className='shrink-0 text-primary' />
                <div>
                  <h3 className='font-bold'>Before you begin</h3>
                  <p className='text-sm'>{live ? 'Use fictional answers. Vapi transcribes the live call, and the application stores the verified transcript and drafts observations for recruiter review.' :
                    durable ? 'This pilot generates synthetic voice turns. It stores those turns and draft observations for the recruiter. Use this pilot only with synthetic interviews.' :
                    demo ? 'Answer each question by typing or speaking. The report quotes your own answers and is saved only in this browser.' :
                    'The AI voice provider processes your audio and transcribes the interview. Allow microphone access when prompted and use a quiet place.'}</p>
                </div>
              </div>
              <label className='flex gap-2 text-sm'>
                <input type='checkbox' checked={consent} onChange={(event) => setConsent(event.target.checked)} />
                {live ? 'I agree to the live voice test, transcription, and recruiter review of draft observations.' :
                  durable ? 'I agree to store the synthetic transcript and draft observations.' :
                  `I agree to start the ${demo ? 'demo interview' : 'voice interview and transcription'}.`}
              </label>
              {joinError && <p role='alert' className='text-red-700'>{joinError}</p>}
              <Button className='mt-5 w-full font-bold' disabled={(!durable && !name.trim()) || !consent} onClick={join}><Video /> Join Interview</Button>
            </>
          ) : null}
      </div>
    </div>
  );
}
