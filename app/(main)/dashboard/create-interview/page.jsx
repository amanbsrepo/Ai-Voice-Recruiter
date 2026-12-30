'use client';

import { ArrowLeft } from 'lucide-react';
import { Progress } from '@/components/ui/progress';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { toast } from 'sonner';
import FormContainer from './_components/FormContainer';
import QuestionList from './_components/QuestionList';
import InterviewLink from './_components/InterviewLink';
import { defaultInterviewSettings, settingsIssue } from '@/lib/interviewSettings';
import { questionRequestSchema } from '@/lib/contracts';

export default function CreateInterview() {
  const router = useRouter();
  const [step, setStep] = useState(1);
  const [formData, setFormData] = useState({ jobPosition: '', jobDescription: '', duration: '', type: [], settings: defaultInterviewSettings });
  const [resumeName, setResumeName] = useState('');
  const [published, setPublished] = useState(null);

  function goToNext() {
    const issue = formData.duration && settingsIssue(formData.duration, formData.settings);
    if (issue) { toast.error(issue); return; }
    const valid = questionRequestSchema.safeParse(formData);
    if (!valid.success) {
      toast.error('Enter a job title, a job description of at least 10 characters, a duration, and an interview type.');
      return;
    }
    setStep(2);
  }

  return (
    <div className='px-10 md:px-18 lg:px-30 xl:px-36'>
      <div className='flex items-center gap-4'>
        <button aria-label='Back' onClick={() => step === 2 ? setStep(1) : router.back()}><ArrowLeft /></button>
        <h2 className='text-2xl font-bold'>Create New Interview</h2>
      </div>
      <Progress value={step * 100 / 3} className='my-5' />
      {step === 1 && <FormContainer formData={formData} resumeName={resumeName} onResumeName={setResumeName} goToNext={goToNext}
        onHandleInputChange={(field, value) => setFormData((current) => ({ ...current, [field]: value }))} />}
      {step === 2 && <QuestionList formData={formData} onCreateLink={(interview_id, questionCount) => {
        setPublished({ interview_id, questionCount });
        setStep(3);
      }} />}
      {step === 3 && <InterviewLink {...published} formData={formData} />}
    </div>
  );
}
