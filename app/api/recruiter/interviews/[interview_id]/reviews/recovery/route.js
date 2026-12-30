import { recoverObservation } from '@/lib/observationRecovery';

export const runtime = 'nodejs';

export function POST(request, { params }) {
  return recoverObservation(request, params);
}
