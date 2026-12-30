'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { InterviewType } from '@/services/Constants';
import { defaultInterviewSettings, settingsIssue } from '@/lib/interviewSettings';
import InterviewSettings from '../../dashboard/create-interview/_components/InterviewSettings';
import { interviewDurations } from '@/lib/contracts';

export default function MatchResult({ result, jobPosition, onCreateInterview, onStartOver }) {
  const [showSetup, setShowSetup] = useState(false);
  const [duration, setDuration] = useState('');
  const [settings, setSettings] = useState(defaultInterviewSettings);
  const [types, setTypes] = useState(['Technical', 'Behavioral']);

  return (
    <div className='flex flex-col gap-5'>
      <section className='rounded-xl bg-white p-5'>
        <h2 className='text-lg font-bold'>Resume evidence{jobPosition ? ` for ${jobPosition}` : ''}</h2>
        <p className='mt-2 text-sm text-gray-700'>{result.summary}</p>
        {result.evidence.length ? (
          <ul className='mt-4 space-y-3'>
            {result.evidence.map(({ requirement, quote, source }, index) => (
              <li key={index} className='rounded-xl border p-3'>
                <strong>{requirement}</strong>
                <blockquote className='text-sm text-gray-600'>{quote}</blockquote>
                {source && <p className='text-xs text-gray-500'>Resume excerpt {source.id}</p>}
              </li>
            ))}
          </ul>
        ) : <p className='mt-3 text-sm'>No resume excerpts were identified.</p>}
      </section>
      {result.topicsToVerify.length > 0 && (
        <section className='rounded-xl bg-white p-5'>
          <h2 className='font-bold'>Topics to clarify</h2>
          <ul className='ml-5 list-disc text-sm'>{result.topicsToVerify.map((topic, index) => <li key={index}>{topic}</li>)}</ul>
        </section>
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
