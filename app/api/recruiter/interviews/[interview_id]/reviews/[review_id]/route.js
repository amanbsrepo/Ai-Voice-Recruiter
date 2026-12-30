import { serveObservationReview } from '@/lib/observationReviewApi';

export const runtime = 'nodejs';

export function GET(request, { params }) {
  return serveObservationReview(request, params, 'read');
}

export function POST(request, { params }) {
  return serveObservationReview(request, params, 'decide');
}
