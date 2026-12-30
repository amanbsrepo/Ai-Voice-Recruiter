'use client';

import { useState } from 'react';
import { Check, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/progress';
import { InterviewType } from '@/services/Constants';
import { defaultInterviewSettings, settingsIssue } from '@/lib/interviewSettings';
import InterviewSettings from '../../dashboard/create-interview/_components/InterviewSettings';
import { interviewDurations } from '@/lib/contracts';

function SkillList({ title, skills, empty, found = false }) {
  const Icon = found ? Check : X;
  return (
    <section className='rounded-xl bg-white p-5'>
      <h3 className='font-bold'>{title} ({skills.length})</h3>
      {skills.length ? (
        <ul className='mt-3 space-y-2 text-sm'>
          {skills.map((name) => (
            <li key={name} className='flex items-center gap-2'>
              <Icon className={`size-4 shrink-0 ${found ? 'text-green-700' : 'text-red-600'}`} />{name}
            </li>
          ))}
        </ul>
      ) : <p className='mt-3 text-sm text-gray-600'>{empty}</p>}
    </section>
  );
}

export default function MatchResult({ result, jobPosition, onCreateInterview, onStartOver }) {
  const [showSetup, setShowSetup] = useState(false);
  const [duration, setDuration] = useState('');
  const [settings, setSettings] = useState(defaultInterviewSettings);
  const [types, setTypes] = useState(['Technical', 'Behavioral']);

  return (
    <div className='flex flex-col gap-5'>
      <section className='rounded-xl bg-white p-5'>
        <h2 className='text-lg font-bold'>Resume match{jobPosition ? ` for ${jobPosition}` : ''}</h2>
        {result.score === null ? (
          <p className='mt-3 text-sm'>No known skills were found in this job description. Go back and add the skills the role needs.</p>
        ) : (
          <>
            <p className='mt-3 text-5xl font-bold text-primary'>{result.score}%</p>
            <p className='mt-1 text-sm text-gray-600'>
              The resume shows {result.matched.length} of the {result.matched.length + result.missing.length} skills in the job description.
            </p>
            <Progress value={result.score} aria-label='Resume match' className='mt-4' />
          </>
        )}
      </section>
      {result.score !== null && (
        <div className='grid gap-5 md:grid-cols-2'>
          <SkillList title='In the resume' skills={result.matched} empty='None of the listed skills were found.' found />
          <SkillList title='Not in the resume' skills={result.missing} empty='Every listed skill was found.' />
        </div>
      )}
      <section className='rounded-xl bg-white p-5'>
        <div className='flex flex-wrap items-center justify-between gap-4'>
          <h2 className='font-bold'>Create interview from resume</h2>
          <div className='flex gap-3'>
            <Button variant='outline' onClick={onStartOver}>Check another resume</Button>
            {!showSetup && <Button onClick={() => setShowSetup(true)}>Create interview</Button>}
          </div>
        </div>
        {showSetup && (
          <div className='mt-6 space-y-4 border-t pt-5'>
            <label className='block text-sm'>
              Interview duration
              <select className='ml-3 rounded-md border p-2' value={duration} onChange={(event) => setDuration(event.target.value)}>
                <option value=''>Select duration</option>
                {interviewDurations.map((value) => <option key={value}>{value}</option>)}
              </select>
            </label>
            <fieldset className='flex flex-wrap gap-3'>
              <legend className='mb-2 text-sm'>Interview type</legend>
              {InterviewType.map(({ title }) => (
                <Button key={title} variant={types.includes(title) ? 'default' : 'outline'} aria-pressed={types.includes(title)}
                  onClick={() => setTypes((current) => current.includes(title) ? current.filter((type) => type !== title) : [...current, title])}>
                  {title}
                </Button>
              ))}
            </fieldset>
            <InterviewSettings settings={settings} duration={duration} onChange={setSettings} />
            <Button disabled={!duration || !types.length || Boolean(settingsIssue(duration, settings))}
              onClick={() => onCreateInterview({ duration, type: types, settings })}>Generate Questions</Button>
          </div>
        )}
      </section>
    </div>
  );
}
