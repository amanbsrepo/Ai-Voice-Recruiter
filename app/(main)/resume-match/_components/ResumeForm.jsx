'use client';

import { useState } from 'react';
import { ArrowRight, Loader2 } from 'lucide-react';
import ResumeUpload from '@/components/ResumeUpload';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';

export default function ResumeForm({ values, onChange, onSubmit, submitting }) {
  const [reading, setReading] = useState(false);
  const setResume = (text, name) => {
    onChange('resumeText', text);
    onChange('resumeName', name);
  };
  const missing = [
    !values.jobPosition.trim() && 'the job position',
    values.jobDescription.trim().length < 20 && 'a job description of at least 20 characters',
    values.resumeText.trim().length < 80 && 'a resume',
  ].filter(Boolean);

  return (
    <div className='rounded-xl bg-white p-5'>
      <label className='block text-sm font-medium'>
        Job Position
        <Input className='mt-2' placeholder='e.g. Full Stack Developer' maxLength={160} value={values.jobPosition}
          onChange={(event) => onChange('jobPosition', event.target.value)} />
      </label>
      <label className='mt-5 block text-sm font-medium'>
        Job Description
        <Textarea className='mt-2 h-[200px]' placeholder='Paste the job description here' maxLength={6000} value={values.jobDescription}
          onChange={(event) => onChange('jobDescription', event.target.value)} />
      </label>
      <div className='mt-5'>
        <h2 className='text-sm font-medium'>Candidate Resume</h2>
        <ResumeUpload fileName={values.resumeName} onResume={setResume} onRemove={() => setResume('', '')} onReading={setReading} />
        {!values.resumeName && (
          <label className='mt-4 block text-sm font-medium'>
            Or paste the resume text
            <Textarea className='mt-2 h-[140px]' maxLength={12000} disabled={reading} value={values.resumeText}
              onChange={(event) => onChange('resumeText', event.target.value)} />
          </label>
        )}
      </div>
      <div className='mt-7 flex flex-wrap items-center justify-end gap-4'>
        {missing.length > 0 && <p className='text-sm text-gray-500'>Add {missing.join(', ')}.</p>}
        <Button onClick={onSubmit} disabled={missing.length > 0 || submitting || reading}>
          {submitting && <Loader2 className='animate-spin' />}
          Match It <ArrowRight />
        </Button>
      </div>
    </div>
  );
}
