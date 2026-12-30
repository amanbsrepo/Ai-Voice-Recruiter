import { apiError, apiJSON, readJSON, requireRecruiterSession } from '@/lib/api';
import { reviewResume } from '@/lib/agents/preparation.js';
import { graphValue } from '@/lib/agents/runtime';
import { resumeRequestSchema } from '@/lib/contracts';
import { localPreparationEnabled } from '@/lib/localPreparation';
import { offlineMode } from '@/lib/offline';

export const runtime = 'nodejs';

export async function POST(request) {
  try {
    const session = await requireRecruiterSession(request);
    const scope = offlineMode ? { kind: 'offline' } : { kind: 'recruiter', recruiterId: session.user.id };
    const data = await readJSON(request, resumeRequestSchema, 80_000);
    return apiJSON(graphValue(await reviewResume(data, { scope, localFixture: localPreparationEnabled(), signal: request.signal })));
  } catch (error) {
    return apiError(error, 'Could not analyse the resume. Please try again.');
  }
}
