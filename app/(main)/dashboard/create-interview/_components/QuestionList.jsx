import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import axios from 'axios';
import { Loader2Icon, RefreshCw } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { recruiterHeaders } from '@/services/supabaseClient';
import { useUser } from '@/app/provider';
import { publishInterview } from '@/services/recruiterInterviews';
import { questionRequestSchema, questionsSchema } from '@/lib/contracts';
import { questionListIssue } from '@/lib/interviewSettings';
import { v4 as uuidv4 } from 'uuid';

export default function QuestionList({ formData, onCreateLink }) {
  const [generation, setGeneration] = useState(0);
  const [questions, setQuestions] = useState([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const publication = useRef(null);
  const savingRef = useRef(false);
  const { user } = useUser();
  const editIssue = questions.length ? questionListIssue(formData.settings, questions) : null;

  useEffect(() => {
    const controller = new AbortController();

    // Deferring one tick cancels the first development Strict Mode effect before dispatch.
    const timer = setTimeout(async () => {
      setLoading(true);
      setError('');
      try {
        const input = questionRequestSchema.parse(formData);
        const headers = await recruiterHeaders();
        if (controller.signal.aborted) return;
        const { data } = await axios.post('/api/ai-model', input, { headers, signal: controller.signal });
        setQuestions(questionsSchema.parse(data).interviewQuestions);
      } catch (failure) {
        if (!controller.signal.aborted) setError(failure.response?.data?.error || 'Check the interview details and try again.');
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }, 0);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [formData, generation]);

  async function publish() {
    const result = questionsSchema.safeParse({ interviewQuestions: questions });
    if (!result.success || editIssue || !user || savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    publication.current ??= uuidv4();

    try {
      const saved = await publishInterview({
        interviewId: publication.current,
        jobPosition: formData.jobPosition.trim(),
        jobDescription: formData.jobDescription.trim(),
        duration: formData.duration,
        type: formData.type,
        ...(formData.settings ? { settings: formData.settings } : {}),
        questionList: result.data.interviewQuestions.map(({ type, question, difficulty }) => ({
          type, question, ...(difficulty ? { difficulty } : {}),
        })),
      });
      if (!saved) throw new Error();
      onCreateLink(publication.current, questions.length);
    } catch {
      toast.error('Could not publish this interview. Please try again.');
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  return (
    <div>
      {loading && <p className='flex items-center gap-3 rounded-xl border p-5' role='status'><Loader2Icon className='animate-spin' />Generating interview questions…</p>}
      {!loading && error && (
        <div className='flex items-center justify-between gap-3 rounded-xl bg-red-50 p-5'>
          <p role='alert'>{error}</p>
          <Button variant='outline' onClick={() => setGeneration((value) => value + 1)}><RefreshCw />Try again</Button>
        </div>
      )}
      {!error && !loading && questions.length > 0 && (
        <div className='rounded-xl border bg-white p-5'>
          <h2 className='mb-5 text-lg font-bold'>Review interview questions</h2>
          {questions.map(({ type, question, difficulty, grounding }, index) => (
            <label key={index} className='mb-3 block rounded-xl border p-3'>
              <span className='text-sm text-primary'>Question {index + 1} · {type}{difficulty && ` · ${difficulty}`}</span>
              {grounding && [...grounding.requirements, ...grounding.resume].length > 0 &&
                <span className='ml-2 text-xs text-gray-600'>Draft source IDs {[...grounding.requirements, ...grounding.resume].join(', ')}</span>}
              <Textarea value={question} maxLength={350} disabled={saving} onChange={(event) => {
                setQuestions((previous) => previous.map((item, i) =>
                  i === index ? { ...item, question: event.target.value } : item
                ));
              }} />
            </label>
          ))}
        </div>
      )}
      {editIssue && !loading && !error && <p className='mt-3 text-sm text-red-700' role='alert'>{editIssue}</p>}
      <div className='mt-10 flex justify-end'>
        <Button onClick={publish} disabled={saving || loading || Boolean(error || editIssue) || !questions.length || questions.some(({ question }) => !question.trim())}>
          {saving ? 'Publishing…' : 'Create Interview Link & Finish'}
        </Button>
      </div>
    </div>
  );
}
