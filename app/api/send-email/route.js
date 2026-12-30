import { apiError, apiJSON, readJSON, requireRecruiterSession } from '@/lib/api';
import { offlineEmailSchema } from '@/lib/contracts';
import { simulateEmail } from '@/lib/emailService';
import { localPreparationEnabled } from '@/lib/localPreparation';
import { offlineMode } from '@/lib/offline';

export async function POST(request) {
  if (!offlineMode && !localPreparationEnabled()) return apiJSON({ error: 'Email delivery is disabled pending an approved workflow.' }, 403);

  try {
    if (!offlineMode) await requireRecruiterSession(request);
    const message = await readJSON(request, offlineEmailSchema, 15_000);
    return apiJSON(simulateEmail(message));
  } catch (error) {
    return apiError(error, 'Could not simulate email delivery.');
  }
}
