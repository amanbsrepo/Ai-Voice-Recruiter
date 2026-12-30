import Link from 'next/link';

export const metadata = { title: 'Privacy | AI Voice Recruiter' };

const sections = [
  ['Demo', [
    'The demo needs no account. Your interviews, answers, and reports stay in your browser.',
    'Resumes, job descriptions, and answers are sent to this site to be processed. They are not stored, and no AI provider receives them.',
    'If you choose to speak an answer, your browser may send the audio to its own speech service.',
  ]],
  ['Google sign-in', [
    'We receive your name, email address, and profile picture from Google. They are used only to sign you in and show your profile.',
    'We store the job descriptions, questions, invitations, and reports you create. Other recruiters cannot see them.',
    'Resume files and resume text are not stored.',
  ]],
  ['Services that process data', [
    'Supabase handles sign-in and stores the database. Vercel hosts the site.',
    'OpenRouter and the AI model it selects receive the job details, and the resume text if you add one, to write questions. Common personal details in a resume are masked first, but masking can miss some. A free model provider may keep what it receives.',
    'Do not enter confidential information. This is a portfolio project.',
  ]],
  ['Your choices', [
    'You can delete an interview from the dashboard. This also deletes its reports.',
    'We do not sell your data or use it for advertising.',
  ]],
];

export default function PrivacyPage() {
  return (
    <main className='mx-auto max-w-2xl p-6 pb-20 md:py-16'>
      <h1 className='text-2xl font-bold'>Privacy</h1>
      <p className='mt-2 text-sm text-gray-600'>AI Voice Recruiter. Last updated 30 December 2026.</p>
      {sections.map(([title, lines]) => (
        <section key={title} className='mt-8'>
          <h2 className='text-lg font-semibold'>{title}</h2>
          <ul className='mt-2 list-disc space-y-2 pl-5'>{lines.map((line) => <li key={line}>{line}</li>)}</ul>
        </section>
      ))}
      <p className='mt-8'>
        To ask a question or have your account deleted, open an issue on{' '}
        <a className='underline' href='https://github.com/amanbsrepo/Ai-Voice-Recruiter/issues'>GitHub</a>. Do not include personal details in the issue.
      </p>
      <Link className='mt-6 inline-block underline' href='/auth'>Back to sign-in</Link>
    </main>
  );
}
