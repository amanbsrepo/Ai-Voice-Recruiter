'use client';

import { useContext, useEffect, useRef, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import Image from 'next/image';
import { Loader2Icon, Mic, MicOff, Phone, Timer } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { InterviewDataContext } from '@/context/InterviewDataContext';
import { offlineMode } from '@/lib/offline';
import { createMockVoice } from '@/lib/mockVoice';
import { createVoiceSession, liveVoiceTestSeconds, savedAssistantCall } from '@/lib/voiceSession';
import { feedbackSchema } from '@/lib/contracts';
import { supabase } from '@/services/supabaseClient';
import AlertConfirmation from './_components/AlertConfirmation';

function demoSeconds(interview) {
  const seconds = (Number.parseInt(interview.duration, 10) || 15) * 60;
  return Math.min(seconds, 3600);
}

export default function LegacyVoice({ liveTest, liveWorkflow }) {
  const { interviewInfo, setInterviewInfo } = useContext(InterviewDataContext);
  const { interview_id } = useParams();
  const router = useRouter();
  const [durable, setDurable] = useState(null);
  const attempt = liveWorkflow ? durable?.attempt : interviewInfo?.interviewId === interview_id ? interviewInfo : null;
  const liveEndpoint = `/api/interview/${encodeURIComponent(interview_id)}/attempt`;
  const voice = useRef(null);
  const dispatched = useRef(false);
  const [retry, setRetry] = useState(0);
  const [state, setState] = useState(offlineMode ? 'connecting' : 'ready');
  const [error, setError] = useState('');
  const [assistantSpeaking, setAssistantSpeaking] = useState(false);
  const [muted, setMuted] = useState(false);
  const [startedAt, setStartedAt] = useState(null);
  const [elapsed, setElapsed] = useState(0);
  const [transcripts, setTranscripts] = useState(0);
  const key = process.env.NEXT_PUBLIC_VAPI_PUBLIC_KEY?.trim();
  const assistantId = process.env.NEXT_PUBLIC_VAPI_ASSISTANT_ID?.trim();
  const liveReady = liveWorkflow ? Boolean(key && attempt?.status === 'created' && !durable.startReserved) :
    Boolean(liveTest && key && assistantId);

  useEffect(() => {
    if (!liveWorkflow) return;
    const controller = new AbortController();
    fetch(liveEndpoint, { signal: controller.signal, cache: 'no-store' })
      .then(async (response) => {
        if (!response.ok) throw new Error();
        const result = await response.json();
        if (!controller.signal.aborted) setDurable(result);
      })
      .catch(() => {
        if (!controller.signal.aborted) setError('Could not restore this interview attempt.');
      });
    return () => controller.abort();
  }, [liveEndpoint, liveWorkflow]);

  useEffect(() => {
    if (startedAt === null || state !== 'active') return;
    const interval = setInterval(() => setElapsed(Math.floor((Date.now() - startedAt) / 1000)), 1000);
    return () => clearInterval(interval);
  }, [startedAt, state]);

  useEffect(() => {
    if (!attempt || attempt.outcome || (!offlineMode && (!liveReady || !retry))) return;
    const controller = new AbortController();
    let session;
    let microphone;

    function fail(message) {
      if (controller.signal.aborted) return;
      setError(message);
      setState('failed');
    }

    async function saveOutcome(result) {
      if (liveWorkflow) {
        microphone?.stop();
        void fetch(liveEndpoint, { method: 'POST', keepalive: true,
          headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'finish' }),
        }).catch(() => {});
        router.replace(`/interview/${interview_id}/completed`);
        return;
      }
      let outcome = 'ended';
      if (offlineMode) {
        setState('saving');
        try {
          const response = await fetch('/api/ai-feedback', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ turns: result.turns }),
            signal: controller.signal,
          });
          if (!response.ok) throw new Error();
          const observations = feedbackSchema.parse(await response.json());
          if (controller.signal.aborted) return;
          const { error: insertError } = await supabase.from('interview_results').upsert({
            id: attempt.attemptId,
            interview_id,
            fullname: attempt.name,
            completed_at: new Date().toISOString(),
            conversation_transcript: observations,
          }, { onConflict: 'id', ignoreDuplicates: true });
          if (insertError) throw insertError;
          outcome = 'saved';
        } catch {
          outcome = 'unsaved';
        }
      }
      if (controller.signal.aborted) return;
      setInterviewInfo({ ...attempt, outcome });
      router.replace(`/interview/${interview_id}/completed`);
    }

    const init = setTimeout(async () => {
      setMuted(false);
      setError('');
      setStartedAt(null);
      setElapsed(0);
      setAssistantSpeaking(false);
      setTranscripts(0);
      setState('connecting');

      try {
        let client;
        let options;
        if (liveWorkflow) {
          try {
            const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
            const [track] = stream.getAudioTracks();
            stream.getTracks().filter((item) => item !== track).forEach((item) => item.stop());
            if (!track || track.readyState === 'ended') throw new Error();
            if (controller.signal.aborted) { track.stop(); return; }
            microphone = track;
          } catch {
            fail('Microphone access is unavailable. Check browser permissions and try again.');
            return;
          }
          const Vapi = (await import('@vapi-ai/web')).default;
          if (controller.signal.aborted) return;
          dispatched.current = true;
          const response = await fetch(liveEndpoint, {
            method: 'POST', cache: 'no-store', signal: controller.signal,
            headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'start' }),
          });
          if (!response.ok) throw new Error();
          const { join } = await response.json();
          client = new Vapi(key, undefined, undefined, { audioSource: microphone });
          options = [join];
        } else if (!offlineMode) {
          const response = await fetch(`/api/interview/${encodeURIComponent(interview_id)}`, {
            signal: controller.signal, cache: 'no-store',
          });
          if (!response.ok) {
            fail('This interview session is no longer available. Check your invitation.');
            return;
          }
          const interview = await response.json();
          try {
            options = savedAssistantCall(assistantId, interview);
          } catch {
            fail('The saved voice assistant or approved question plan is invalid.');
            return;
          }
          if (controller.signal.aborted) return;
          client = new (await import('@vapi-ai/web')).default(key);
        } else {
          client = createMockVoice();
          options = [{}];
        }
        if (controller.signal.aborted) return;
        session = createVoiceSession(client, {
          duration: (offlineMode ? demoSeconds(attempt.interview) : liveVoiceTestSeconds) * 1000,
          connect: liveWorkflow ? (join) => client.reconnect(join) : undefined,
          finalTimeout: offlineMode ? 0 : undefined,
          onState(next, detail) {
            setState(next);
            if (next === 'active') setStartedAt(detail);
            if (next === 'failed') {
              microphone?.stop();
              setError(detail);
            }
          },
          onComplete: saveOutcome,
          onSpeech: setAssistantSpeaking,
          onTranscript: offlineMode ? undefined : () => setTranscripts((count) => count + 1),
          onMute: offlineMode ? undefined : setMuted,
        });
        voice.current = { client, session };
        dispatched.current = true;
        void session.start(...options);
      } catch {
        microphone?.stop();
        fail('Could not initialize the voice interview.');
      }
    }, 0);

    return () => {
      clearTimeout(init);
      controller.abort();
      session?.dispose();
      microphone?.stop();
      voice.current = null;
    };
  }, [assistantId, attempt, interview_id, key, liveEndpoint, liveReady, liveWorkflow, retry, router, setInterviewInfo]);

  if (liveWorkflow && !durable && !error) return <p className='p-12' role='status'>Restoring interview attempt…</p>;
  if (liveWorkflow && (!attempt || (!dispatched.current && (durable.startReserved || attempt.status !== 'created')))) {
    return <div className='p-12'>
      <p>{error || 'The interview attempt is unavailable or has already started.'}</p>
      <Link className='underline' href={`/interview/${interview_id}/completed`}>View interview status</Link>
    </div>;
  }
  if (!attempt || attempt.outcome) {
    return <div className='p-12'>
      <p>There is no active interview in this tab. Reopen the interview link to start again.</p>
      <Link className='underline' href={`/interview/${interview_id}`}>Back to interview link</Link>
    </div>;
  }

  const time = [Math.floor(elapsed / 3600), Math.floor(elapsed / 60) % 60, elapsed % 60]
    .map((part) => String(part).padStart(2, '0')).join(':');
  const busy = ['connecting', 'stopping', 'ending', 'saving'].includes(state);
  function requestStart() {
    setState('connecting');
    setRetry((value) => value + 1);
  }

  return (
    <div className='p-10 md:p-20 lg:px-48 xl:px-56'>
      <h2 className='flex justify-between text-xl font-bold'>
        {offlineMode ? 'Simulated Interview Session' : 'AI Interview Session'}
        <span className='flex items-center gap-2'><Timer />{time}</span>
      </h2>
      <div className='mt-5 grid grid-cols-1 gap-7 md:grid-cols-2'>
        <div className='flex h-[400px] flex-col items-center justify-center gap-3 rounded-lg border bg-white'>
          <Image src='/ai.png' alt='' width={60} height={60} className={`size-[60px] rounded-full object-cover ${assistantSpeaking ? 'animate-pulse' : ''}`} />
          <h3>AI Interviewer</h3>
        </div>
        <div className='flex h-[400px] flex-col items-center justify-center gap-3 rounded-lg border bg-white'>
          <span className='rounded-full bg-primary px-5 py-3 text-2xl font-bold text-white'>{liveWorkflow ? 'C' : attempt.name[0]?.toUpperCase()}</span>
          <h3>{liveWorkflow ? 'Candidate' : attempt.name}</h3>
        </div>
      </div>
      <div className='mt-7 flex items-center justify-center gap-5'>
        <Button size='icon' variant='secondary' disabled={state !== 'active'} aria-label={muted ? 'Unmute microphone' : 'Mute microphone'}
          onClick={() => {
            try {
              const client = voice.current.client;
              client.setMuted(!muted);
              if (offlineMode) setMuted(!muted);
            } catch {
              setError('Could not change microphone state.');
            }
          }}>
          {muted ? <MicOff /> : <Mic />}
        </Button>
        <AlertConfirmation stopInterview={() => voice.current?.session.stop()}>
          <Button size='icon' variant='destructive' disabled={state !== 'active'} aria-label='End interview'><Phone /></Button>
        </AlertConfirmation>
        {!offlineMode && state === 'ready' && liveReady &&
          <Button onClick={requestStart}>Start two-minute voice test</Button>}
        {state === 'failed' && (offlineMode || !dispatched.current) &&
          <Button variant='outline' onClick={requestStart}>Retry call</Button>}
      </div>
      <p className='mt-5 text-center text-sm' role='status'>
        {busy && <Loader2Icon className='mr-2 inline animate-spin' />}
        {state === 'active' ? 'Interview in progress…' : state === 'connecting' ? 'Connecting…' :
          state === 'saving' ? 'Saving demo observations…' : busy ? 'Ending interview…' : ''}
      </p>
      {!offlineMode && !liveReady && <p className='mt-3 text-center text-sm'>
        {liveWorkflow ? 'A fresh call is unavailable for this attempt.' : 'The live voice test is not enabled or configured.'}
      </p>}
      {!offlineMode && state === 'active' && <p className='mt-2 text-center text-sm'>Final transcript events received: {transcripts}</p>}
      {error && <p className='text-center text-sm text-red-700' role='alert'>{error}</p>}
    </div>
  );
}
