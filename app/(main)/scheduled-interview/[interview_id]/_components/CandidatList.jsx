import moment from 'moment';
import CandidateFeedbackDialog from './CandidateFeedbackDialog';
import exportToCSV from '@/lib/exportToCSV';
import { completedDate } from '@/lib/interviews';
import { Button } from '@/components/ui/button';

export default function CandidateList({ candidateList = [] }) {
  return (
    <div>
      <h2 className='font-bold'>Candidates ({candidateList.length})</h2>
      {candidateList.length > 0 && (
        <Button onClick={() => exportToCSV(candidateList)} className='mt-4'>Download CSV</Button>
      )}
      {candidateList.map((candidate, index) => {
        const date = completedDate(candidate);
        return (
          <div key={candidate.id ?? index} className='mt-5 flex items-center justify-between gap-3 rounded-lg border bg-white p-5 shadow-sm'>
            <span className='rounded-full bg-primary px-4 py-3 font-bold text-white'>
              {candidate.fullname?.[0]?.toUpperCase() || '?'}
            </span>
            <div className='flex-1'>
              <h3 className='font-bold'>{candidate.fullname || 'Unnamed Candidate'}</h3>
              <p className='text-sm text-gray-500'>{date && moment(date).isValid() ? moment(date).format('MMM DD, YYYY') : 'Completion date unavailable'}</p>
            </div>
            <CandidateFeedbackDialog candidate={candidate} />
          </div>
        );
      })}
    </div>
  );
}
