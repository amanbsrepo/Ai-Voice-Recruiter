import { apiError, apiJSON, readJSON } from '@/lib/api';
import { observeInterview } from '@/lib/agents/observations.js';
import { graphValue } from '@/lib/agents/runtime';
import { feedbackRequestSchema } from '@/lib/contracts';
import { offlineMode } from '@/lib/offline';

export const runtime = 'nodejs';

export async function POST(request) {
  if (!offlineMode) return apiJSON({ error: 'Observation capture requires a verified interview session.' }, 403);

  try {
    const { turns } = await readJSON(request, feedbackRequestSchema, 80_000);
    return apiJSON(graphValue(await observeInterview(turns, { scope: { kind: 'offline' }, signal: request.signal })));
  } catch (error) {
    return apiError(error, 'Could not prepare interview observations.');
  }
}
