import { z } from 'zod';
import { apiError, apiJSON, readJSON, RequestError, requireRecruiterSession } from '@/lib/api';
import { interviewIdSchema } from '@/lib/recruiterRecords';

const sourceSchema = z.object({ interviewId: interviewIdSchema.optional() }).passthrough();

export async function POST(request) {
  try {
    const input = await readJSON(request, sourceSchema, 2048);
    if (!input.interviewId) throw new RequestError(403, 'Choose an owned first-round interview.');
    if (Object.keys(input).length !== 1) throw new RequestError(400, 'Choose an interview without including identity or candidate data.');
    const session = await requireRecruiterSession(request);
    if (!session) throw new RequestError(403, 'A verified recruiter account is required.');
    const { data, error } = await session.db.rpc('create_recruiter_second_round', { p_source: input.interviewId });
    if (error) throw error;
    if (data?.status === 'denied') throw new RequestError(404, 'Eligible interview not found.');
    if (!['created', 'existing'].includes(data?.status) || !interviewIdSchema.safeParse(data.interview_id).success) throw new Error();
    return apiJSON({ interview_id: data.interview_id }, data.status === 'created' ? 201 : 200);
  } catch (error) {
    return apiError(error, 'Could not prepare a second-round interview.');
  }
}
