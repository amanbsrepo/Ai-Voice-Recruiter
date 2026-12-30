import { apiError, apiJSON, readJSON, requireRecruiterSession } from '@/lib/api';
import { resumeRequestSchema } from '@/lib/contracts';
import { matchResume } from '@/lib/skillMatch';

export const runtime = 'nodejs';

export async function POST(request) {
  try {
    await requireRecruiterSession(request);
    return apiJSON(matchResume(await readJSON(request, resumeRequestSchema, 80_000)));
  } catch (error) {
    return apiError(error, 'Could not match the resume. Please try again.');
  }
}
