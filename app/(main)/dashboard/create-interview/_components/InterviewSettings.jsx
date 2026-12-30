import { Input } from '@/components/ui/input';
import { experienceLevels, interviewDifficulties, questionDifficulties, settingsIssue } from '@/lib/interviewSettings';

export default function InterviewSettings({ settings, duration, onChange }) {
  const change = (field, value) => onChange({ ...settings, [field]: value });
  const issue = duration && settingsIssue(duration, settings);

  return (
    <fieldset className='mt-5 space-y-3'>
      <legend className='text-sm font-medium'>Interview settings</legend>
      <div className='grid gap-3 sm:grid-cols-3'>
        <label className='text-sm'>Experience level
          <select className='mt-1 w-full rounded-md border p-2' value={settings.experience}
            onChange={(event) => change('experience', event.target.value)}>
            {experienceLevels.map((level) => <option key={level} value={level}>{level === 'Fresher' ? 'Fresher / Entry-level' : level}</option>)}
          </select>
        </label>
        <label className='text-sm'>Difficulty
          <select className='mt-1 w-full rounded-md border p-2' value={settings.difficulty}
            onChange={(event) => change('difficulty', event.target.value)}>
            {interviewDifficulties.map((level) => <option key={level}>{level}</option>)}
          </select>
        </label>
        <label className='text-sm'>Question count
          <Input className='mt-1' type='number' min={1} max={20} value={settings.questionCount || ''}
            onChange={(event) => change('questionCount', Number(event.target.value))} />
        </label>
      </div>
      {settings.difficulty === 'Mixed' && (
        <div className='grid gap-3 sm:grid-cols-3'>
          {questionDifficulties.map((level) => (
            <label key={level} className='text-sm'>{level} (%)
              <Input className='mt-1' type='number' min={0} max={100} value={settings.mix[level]}
                onChange={(event) => change('mix', { ...settings.mix, [level]: Number(event.target.value) })} />
            </label>
          ))}
        </div>
      )}
      <label className='flex items-center gap-2 text-sm'>
        <input type='checkbox' checked={settings.adaptiveFollowUps}
          onChange={(event) => change('adaptiveFollowUps', event.target.checked)} />
        Adaptive follow-ups
      </label>
      {issue && <p className='text-sm text-red-700' role='alert'>{issue}</p>}
    </fieldset>
  );
}
