import { redirect } from 'next/navigation';

export default async function ScheduledInterview({ params }) {
  const { interview_id } = await params;
  redirect(`/scheduled-interview/${encodeURIComponent(interview_id)}/details`);
}
