import { apiError, apiJSON, requireRecruiterSession } from '@/lib/api';
import { interviewIdSchema, reportFields } from '@/lib/recruiterRecords';

async function ownedInterview(request, params, operation) {
  try {
    const session = await requireRecruiterSession(request);
    if (!session) return apiJSON({ error: 'Offline mode uses browser storage.' }, 403);
    const { interview_id } = await params;
    if (!interviewIdSchema.safeParse(interview_id).success) return apiJSON({ error: 'Interview not found.' }, 404);

    const table = session.db.from('interviews');
    if (operation === 'delete') {
      const { count, error } = await table.delete({ count: 'exact' }).eq('interview_id', interview_id);
      if (error || count === null) throw error || new Error('Missing delete count.');
      if (count !== 1) return apiJSON({ error: 'Interview not found.' }, 404);
      return apiJSON({ interview: { interview_id } });
    }
    const { data, error } = await table.select(reportFields).eq('interview_id', interview_id).maybeSingle();
    if (error) throw error;
    if (!data) return apiJSON({ error: 'Interview not found.' }, 404);
    return apiJSON({ interview: data });
  } catch (error) {
    return apiError(error, operation === 'delete' ? 'Could not delete this interview.' : 'Could not load this interview.');
  }
}

export function GET(request, { params }) {
  return ownedInterview(request, params, 'read');
}

export function DELETE(request, { params }) {
  return ownedInterview(request, params, 'delete');
}
