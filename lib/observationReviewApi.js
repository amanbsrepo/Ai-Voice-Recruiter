import { apiError, apiJSON, readJSON, RequestError, requireRecruiterSession } from './api.js';
import { decisionInput, observationReviewEnabled, runObservationReview } from './agents/observationReview.js';
import { CheckpointError } from './agents/checkpointStorage.js';
import { interviewIdSchema } from './recruiterRecords.js';

export async function serveObservationReview(request, params, operation) {
  if (!observationReviewEnabled()) return apiJSON({ error: 'Observation review is unavailable.' }, 404);
  try {
    const recruiter = await requireRecruiterSession(request);
    const { interview_id, review_id } = await params;
    if (!recruiter || !interviewIdSchema.safeParse(interview_id).success ||
      (operation !== 'list' && !interviewIdSchema.safeParse(review_id).success)) {
      throw new RequestError(404, 'Observation review not found.');
    }
    const rpc = async (name, args) => {
      const { data, error } = await recruiter.db.rpc(name, { p_interview: interview_id, ...args }).abortSignal(request.signal);
      if (error) throw new RequestError(503, 'Could not access the observation review.');
      if (data === null || data?.status === 'denied') throw new RequestError(404, 'Observation review not found.');
      return data;
    };
    if (operation === 'list') return apiJSON({ reviews: await rpc('list_observation_reviews', {}) });
    if (operation === 'read') return apiJSON(await rpc('read_observation_review', { p_review: review_id }));
    if (request.headers.get('content-type')?.split(';')[0].trim() !== 'application/json') {
      throw new RequestError(415, 'Expected a JSON review decision.');
    }
    const decision = await readJSON(request, decisionInput, 4096);
    const receipt = await rpc('decide_observation_review', {
      p_review: review_id, p_version: decision.version, p_fingerprint: decision.fingerprint,
      p_action: decision.action, p_replacement: decision.replacement ?? null, p_note: decision.note ?? null,
    });
    if (receipt.status === 'recorded') {
      return apiJSON(await runObservationReview({ reviewId: review_id, resumeKey: receipt.resumeKey }, { signal: request.signal }));
    }
    if (receipt.status === 'expired') throw new RequestError(410, 'This observation review expired or was revoked.');
    if (receipt.status === 'invalid_decision') throw new RequestError(400, 'This review decision or replacement excerpt is invalid.');
    if (['stale_version','stale_source','decision_conflict'].includes(receipt.status)) {
      throw new RequestError(409, 'The draft, source evidence, or recorded decision changed. Reload the review.');
    }
    return apiJSON({ status: receipt.status });
  } catch (error) {
    if (error instanceof CheckpointError) {
      const status = ['denied','stale_source','busy','invalid_checkpoint'].includes(error.code) ? 409 : 503;
      return apiJSON({ error: 'Could not resume this review. Reload before retrying a recorded decision.' }, status);
    }
    return apiError(error, 'Could not process the observation review.');
  }
}
