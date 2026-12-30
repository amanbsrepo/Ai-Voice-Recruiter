import { z } from 'zod';
import { apiError, apiJSON, readJSON, RequestError, requireRecruiterSession } from '@/lib/api';
import { localPreparationEnabled } from '@/lib/localPreparation';
import { interviewIdSchema } from '@/lib/recruiterRecords';

async function ownedInvitationRequest(request, context, run) {
  try {
    const session = await requireRecruiterSession(request);
    if (!session) throw new RequestError(403, 'Offline interviews use browser storage.');
    const { interview_id } = await context.params;
    if (!interviewIdSchema.safeParse(interview_id).success) throw new RequestError(404, 'Interview not found.');
    return await run(session.db, interview_id);
  } catch (error) {
    return apiError(error, 'Could not manage interview invitations.');
  }
}

export function GET(request, context) {
  return ownedInvitationRequest(request, context, async (db, interviewId) => {
    const { data: interview, error: lookupError } = await db.from('interviews').select('interview_id')
      .eq('interview_id', interviewId).maybeSingle();
    if (lookupError) throw lookupError;
    if (!interview) return apiJSON({ error: 'Interview not found.' }, 404);
    const { data, error } = await db.from('candidate_invitations')
      .select('id,created_at,expires_at,revoked_at,redeemed_at')
      .eq('interview_id', interviewId).order('created_at', { ascending: false }).limit(100);
    if (error) throw error;
    return apiJSON({ invitations: data });
  });
}

export function POST(request, context) {
  return ownedInvitationRequest(request, context, async (db, interviewId) => {
    const { data, error } = await db.rpc('issue_interview_invitation', { p_interview_id: interviewId });
    if (error) throw error;
    if (!data) return apiJSON({ error: 'Interview not found.' }, 404);
    return apiJSON({ invitation: data, ...(localPreparationEnabled() ? { mockEmail: true } : {}) }, 201);
  });
}

export function DELETE(request, context) {
  return ownedInvitationRequest(request, context, async (db, interviewId) => {
    const { id } = await readJSON(request, z.object({ id: interviewIdSchema }).strict(), 256);
    const { data, error } = await db.rpc('revoke_interview_invitation', { p_interview_id: interviewId, p_invitation_id: id });
    if (error) throw error;
    if (!data) return apiJSON({ error: 'Invitation not found.' }, 404);
    return apiJSON({ revoked: true });
  });
}
