import { Button } from '@/components/ui/button';
import axios from 'axios';
import { Loader2, Loader2Icon, RefreshCw } from 'lucide-react';
import React, { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner';
import QuestionListContainer from './QuestionListContainer';
import { supabase } from '@/services/supabaseClient';
import { useUser } from '@/app/provider';
import { v4 as uuidv4 } from 'uuid';


function QuestionList({ formData, onCreateLink }) {

  const [loading, setLoading] = useState(true);
  const [questionList, setQuestionList] = useState();
  const [genError, setGenError] = useState('');
  const { user } = useUser();
  const [saveLoading, setSaveLoading] = useState(false);
  const requestedRef = useRef(false); // React strict-mode runs effects twice in dev -> only ask the AI once

  useEffect(() => {
    if (formData && !requestedRef.current) {
      requestedRef.current = true;
      GenerateQuestionList();
    }
  }, [formData])

  const GenerateQuestionList = async () => {
    setLoading(true);
    setGenError('');
    try {
      const result = await axios.post('/api/ai-model', { ...formData });
      const questions = result.data?.interviewQuestions
        || JSON.parse(result.data?.content || '{}')?.interviewQuestions;

      if (!Array.isArray(questions) || questions.length === 0) {
        throw new Error('No questions were generated.');
      }
      setQuestionList(questions);
    }
    catch (e) {
      const message = e?.response?.data?.error || e?.message || 'Server Error, Try Again!';
      console.error('Question generation failed:', message);
      setGenError(message);
      toast.error(message);
    }
    finally {
      setLoading(false);
    }
  }

  const onFinish = async () => {
    if (!questionList?.length) {
      toast.error('Generate the questions first.');
      return;
    }
    setSaveLoading(true);

    const interview_id = uuidv4();

    const payload = {
      jobPosition: formData?.jobPosition,
      jobDescription: formData?.jobDescription,
      duration: formData?.duration,
      type: formData?.type,
      questionList,
      userEmail: user?.email ?? null,
      interview_id,
    };

    // Interview created "according to resume"
    if (formData?.candidateName) payload.candidateName = formData.candidateName;
    if (formData?.candidateEmail) payload.candidateEmail = formData.candidateEmail;
    if (formData?.resume) payload.resumeText = String(formData.resume).slice(0, 12000);
    if (formData?.matchScore !== undefined) payload.resumeMatchScore = formData.matchScore;

    try {
      const { data, error } = await supabase
        .from('interviews')
        .insert(payload)
        .select('interview_id')
        .single();

      if (error) throw error;
      if (!data?.interview_id) throw new Error('The interview was not saved.');

      onCreateLink(data.interview_id, questionList.length);
    } catch (error) {
      console.error('Could not save interview:', error?.message, error?.code, error?.details);

      if (error?.code === 'PGRST205' || error?.code === '42P01') {
        toast.error("Supabase table 'interviews' is missing. Run supabase/schema.sql in the Supabase SQL Editor (see README), then try again.", { duration: 10000 });
      } else if (error?.code === 'PGRST204') {
        toast.error(`A column is missing in your Supabase 'interviews' table (${error.message}). Run supabase/schema.sql again.`, { duration: 10000 });
      } else if (error?.code === '42501') {
        toast.error('Supabase blocked the insert (Row Level Security). Run supabase/schema.sql to add the access policies.', { duration: 10000 });
      } else {
        toast.error(error?.message || 'Could not save the interview. Check your Supabase table and access policies.');
      }
    } finally {
      setSaveLoading(false);
    }
  }

  return (
    <div>
      {loading &&
        <div className='p-5 bg-blue-50 rounded-xl border border-primary flex gap-5 items-center'>
          <Loader2Icon className='animate-spin' />
          <div>
            <h2 className='font-medium'>Generating Interview Questions</h2>
            <p className='text-primary'>
              {formData?.resume
                ? "Our AI is crafting questions from the candidate's resume and the job description"
                : 'Our AI is Crafting personalized questions based on your job position'}
            </p>
          </div>
        </div>
      }

      {!loading && genError &&
        <div className='p-5 bg-red-50 rounded-xl border border-red-200 flex gap-5 items-center justify-between'>
          <div>
            <h2 className='font-medium text-red-700'>Could not generate questions</h2>
            <p className='text-sm text-red-600'>{genError}</p>
          </div>
          <Button variant={'outline'} onClick={() => GenerateQuestionList()}>
            <RefreshCw /> Try again
          </Button>
        </div>
      }

      {questionList?.length > 0 &&
        <div>
          <QuestionListContainer questionList={questionList} />
        </div>
      }

      <div className='flex justify-end mt-10'>
        <Button onClick={() => onFinish()} disabled={saveLoading || loading || !questionList?.length}>
          {saveLoading && <Loader2 className='animate-spin' />}
          Create Interview Link & Finish
        </Button>
      </div>
    </div>
  )
}

export default QuestionList
