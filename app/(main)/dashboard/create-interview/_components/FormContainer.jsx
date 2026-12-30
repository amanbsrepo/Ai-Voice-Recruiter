import { useState } from 'react';
import ResumeUpload from '@/components/ResumeUpload';
import InterviewSettings from './InterviewSettings';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { InterviewType } from '@/services/Constants';
import { interviewDurations } from '@/lib/contracts';
import { Button } from '@/components/ui/button';
import { ArrowRight } from 'lucide-react';

export default function FormContainer({ formData, resumeName, onResumeName, onHandleInputChange, goToNext }) {
  const types = formData.type;
  const [reading, setReading] = useState(false);

  return (
    <div className='rounded-xl bg-white p-5'>
      <label className='block text-sm font-medium'>
        Job Position
        <Input className='mt-2' value={formData.jobPosition} placeholder='e.g. Full Stack Developer' maxLength={160}
          onChange={(event) => onHandleInputChange('jobPosition', event.target.value)} />
      </label>
      <label className='mt-5 block text-sm font-medium'>
        Job Description
        <Textarea className='mt-2 h-[200px]' value={formData.jobDescription} placeholder='Enter the job description' maxLength={6000}
          onChange={(event) => onHandleInputChange('jobDescription', event.target.value)} />
      </label>
      <label className='mt-5 block text-sm font-medium'>
        Interview Duration
        <select className='mt-2 w-full rounded-md border bg-white p-2' value={formData.duration}
          onChange={(event) => onHandleInputChange('duration', event.target.value)}>
          <option value=''>Select Duration</option>
          {interviewDurations.map((value) => <option key={value}>{value}</option>)}
        </select>
      </label>
      <div className='mt-5'>
        <h2 className='text-sm font-medium'>Resume (optional)</h2>
        <ResumeUpload fileName={resumeName} onReading={setReading}
          onResume={(text, name) => { onHandleInputChange('resume', text); onResumeName(name); }}
          onRemove={() => { onHandleInputChange('resume', undefined); onResumeName(''); }} />
      </div>
      <InterviewSettings settings={formData.settings} duration={formData.duration}
        onChange={(settings) => onHandleInputChange('settings', settings)} />
      <fieldset className='mt-5 flex flex-wrap gap-3'>
        <legend className='mb-2 text-sm font-medium'>Interview Type</legend>
        {InterviewType.map(({ title, icon: Icon }) => (
          <Button key={title} type='button' variant={types.includes(title) ? 'default' : 'outline'} aria-pressed={types.includes(title)}
            className='rounded-full' onClick={() => onHandleInputChange('type',
              types.includes(title) ? types.filter((type) => type !== title) : [...types, title]
            )}>
            <Icon />{title}
          </Button>
        ))}
      </fieldset>
      <div className='mt-7 flex justify-end'>
        <Button disabled={reading} onClick={goToNext}>Generate Question <ArrowRight /></Button>
      </div>
    </div>
  );
}
