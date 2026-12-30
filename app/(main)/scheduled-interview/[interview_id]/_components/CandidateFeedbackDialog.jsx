import {
  Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { displayFeedback } from '@/lib/interviews';

export default function CandidateFeedbackDialog({ candidate }) {
  const feedback = displayFeedback(candidate?.conversation_transcript);

  return (
    <Dialog>
      <DialogTrigger asChild><Button variant='outline' className='text-primary'>View Report</Button></DialogTrigger>
      <DialogContent className='max-h-[85vh] max-w-2xl space-y-4 overflow-y-auto'>
        <DialogHeader>
          <DialogTitle>Interview observations</DialogTitle>
          <DialogDescription>{candidate?.fullname || 'Unnamed candidate'}</DialogDescription>
        </DialogHeader>
        <section className='rounded-md bg-secondary p-4'>
          <h3 className='font-bold'>Summary</h3>
          <p className='whitespace-pre-wrap text-sm'>{feedback.summary || 'No summary available.'}</p>
        </section>
        {feedback.observations.length > 0 && (
          <ul className='space-y-3'>
            {feedback.observations.map(({ observation, quote, turn }, index) => (
              <li key={index} className='rounded-md border p-3'>
                <p>{observation}</p>
                <blockquote className='mt-1 text-sm text-gray-600'>Turn {turn} · {quote}</blockquote>
              </li>
            ))}
          </ul>
        )}
        {feedback.followUps.length > 0 && (
          <section>
            <h3 className='font-bold'>Follow-up topics</h3>
            <ul className='ml-5 list-disc text-sm'>{feedback.followUps.map((item, index) => <li key={index}>{item}</li>)}</ul>
          </section>
        )}
      </DialogContent>
    </Dialog>
  );
}
