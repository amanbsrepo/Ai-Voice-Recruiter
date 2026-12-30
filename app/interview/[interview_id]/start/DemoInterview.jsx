'use client';

import { useContext, useEffect, useRef, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import { Loader2Icon, Mic, Square, Volume2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { InterviewDataContext } from '@/context/InterviewDataContext';
import { feedbackSchema } from '@/lib/contracts';
import { answerLimit, answerProblem, appendSpeech, interviewTurns } from '@/lib/demoInterview';
import { supabase } from '@/services/supabaseClient';

export default function DemoInterview() {
  const { interviewInfo, setInterviewInfo } = useContext(InterviewDataContext);
  const { interview_id } = useParams();
  const router = useRouter();
  const attempt = interviewInfo?.interviewId === interview_id ? interviewInfo : null;
  const questions = attempt?.interview.questionList ?? [];
  const [index, setIndex] = useState(0);
  const [answers, setAnswers] = useState([]);
  const [draft, setDraft] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [listening, setListening] = useState(false);
  const [canSpeak, setCanSpeak] = useState(false);
  const recognition = useRef(null);

  useEffect(() => {
    setCanSpeak(Boolean(window.SpeechRecognition ?? window.webkitSpeechRecognition));
    return () => {
      recognition.current?.abort();
      window.speechSynthesis?.cancel();
    };
  }, []);

  if (!attempt || attempt.outcome || !questions.length) {
    return <div className='p-12'>
      <p>There is no active interview in this tab. Reopen the interview link to start again.</p>
      <Link className='underline' href={`/interview/${interview_id}`}>Back to interview link</Link>
    </div>;
  }

  const { question } = questions[index];
  const limit = answerLimit(questions.length);
  const last = index === questions.length - 1;

  function readAloud() {
    window.speechSynthesis?.cancel();
    window.speechSynthesis?.speak(new SpeechSynthesisUtterance(question));
  }

  function toggleSpeech() {
    if (listening) return recognition.current?.stop();
    setError('');
    window.speechSynthesis?.cancel();
    const session = new (window.SpeechRecognition ?? window.webkitSpeechRecognition)();
    session.lang = 'en-US';
    session.continuous = true;
    session.onresult = ({ results, resultIndex }) => {
      for (let item = resultIndex; item < results.length; item++) {
        if (results[item].isFinal) setDraft((value) => appendSpeech(value, results[item][0].transcript, limit));
      }
    };
    session.onerror = ({ error: code }) => {
      if (code !== 'aborted' && code !== 'no-speech') setError('Speech is unavailable in this browser. Type your answer instead.');
    };
    session.onend = () => setListening(false);
    recognition.current = session;
    try {
      session.start();
      setListening(true);
    } catch {
      setError('Speech is unavailable in this browser. Type your answer instead.');
    }
  }

  async function finish(given) {
    const turns = interviewTurns(questions, given);
    if (!turns.length) {
      setError('Answer at least one question to create a report.');
      return;
    }
    setSaving(true);
    try {
      const response = await fetch('/api/ai-feedback', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ turns }),
      });
      if (!response.ok) throw new Error();
      const observations = feedbackSchema.parse(await response.json());
      const { error: failure } = await supabase.from('interview_results').upsert({
        id: attempt.attemptId,
        interview_id,
        fullname: attempt.name,
        completed_at: new Date().toISOString(),
        conversation_transcript: observations,
      }, { onConflict: 'id', ignoreDuplicates: true });
      if (failure) throw failure;
      setInterviewInfo({ ...attempt, outcome: 'saved' });
      router.replace(`/interview/${interview_id}/completed`);
    } catch {
      setError('Could not save the report. Your answers are still here, so you can try again.');
      setSaving(false);
    }
  }

  function next(answer) {
    const problem = answer && answerProblem(answer);
    if (problem) {
      setError(problem);
      return;
    }
    recognition.current?.abort();
    window.speechSynthesis?.cancel();
    const given = [...answers];
    given[index] = answer.trim();
    setAnswers(given);
    setError('');
    if (last) return finish(given);
    setDraft('');
    setIndex(index + 1);
  }

  return (
    <main className='mx-auto max-w-2xl p-6 md:py-16'>
      <h1 className='text-xl font-bold'>{attempt.interview.jobPosition}</h1>
      <p className='mt-1 text-sm text-gray-600'>Question {index + 1} of {questions.length}</p>
      <section className='mt-5 rounded-xl border bg-white p-6'>
        <div className='flex items-start justify-between gap-4'>
          <h2 id='question' className='text-lg font-semibold'>{question}</h2>
          <Button size='icon' variant='outline' aria-label='Read the question aloud' onClick={readAloud}><Volume2 /></Button>
        </div>
        <Textarea className='mt-5 min-h-40' aria-labelledby='question' placeholder='Type your answer' value={draft}
          maxLength={limit} disabled={saving} onChange={(event) => { setDraft(event.target.value); setError(''); }} />
        <div className='mt-2 flex items-center justify-between text-sm text-gray-600'>
          <span role='status'>{listening ? 'Listening…' : ''}</span>
          <span>{draft.length} / {limit}</span>
        </div>
        {error && <p className='mt-2 text-sm text-red-700' role='alert'>{error}</p>}
        <div className='mt-4 flex flex-wrap gap-3'>
          {canSpeak && <Button variant='outline' disabled={saving} onClick={toggleSpeech}>
            {listening ? <><Square /> Stop</> : <><Mic /> Speak your answer</>}
          </Button>}
          <Button variant='ghost' className='ml-auto' disabled={saving} onClick={() => next('')}>Skip</Button>
          <Button disabled={saving || !draft.trim()} onClick={() => next(draft)}>
            {saving && <Loader2Icon className='animate-spin' />}{last ? 'Finish interview' : 'Next question'}
          </Button>
        </div>
      </section>
      {canSpeak && <p className='mt-3 text-sm text-gray-600'>
        Speaking uses your browser&apos;s own speech service, which may process audio online. Typing does not.
      </p>}
    </main>
  );
}
