import { z } from 'zod';
import { NextResponse } from 'next/server';
import { apiError, apiJSON, createPublicDatabase, readJSON } from '@/lib/api';
import { candidateInterview } from '@/lib/interviews';
import { interviewIdSchema } from '@/lib/recruiterRecords';
import { demoInterview, demoInterviewId, demoRequest, offlineMode } from '@/lib/offline';

const capability = z.string().regex(/^[a-f0-9]{64}$/);
const credentialCookie = 'candidate_invitation_session';

function denied(status) {
  if (status === 'expired') return apiJSON({ error: 'This invitation has expired.' }, 410);
  if (status === 'revoked') return apiJSON({ error: 'This invitation was revoked.' }, 410);
  if (status === 'used') return apiJSON({ error: 'This invitation was already used. Ask for a new link.' }, 409);
  return apiJSON({ error: 'A valid invitation is required. Open your invitation link.' }, 404);
}

export async function GET(request, { params }) {
  const { interview_id } = await params;
  if (!interviewIdSchema.safeParse(interview_id).success) return denied();
  if (demoRequest(request)) return interview_id === demoInterviewId ? apiJSON(candidateInterview(demoInterview())) : denied();

  const session = request.cookies.get(credentialCookie)?.value;
  if (!capability.safeParse(session).success) return denied();
  try {
    const { data, error } = await createPublicDatabase().rpc('read_candidate_interview', {
      p_interview_id: interview_id, p_session: session,
    });
    if (error) throw error;
    return data?.status === 'ok' ? apiJSON(data.interview) : denied(data?.status);
  } catch (error) {
    return apiError(error, 'Could not load this interview.');
  }
}

export async function POST(request, { params }) {
  const { interview_id } = await params;
  if (!interviewIdSchema.safeParse(interview_id).success || offlineMode) return denied();
  if (request.headers.get('content-type')?.split(';')[0].trim() !== 'application/json') {
    return apiJSON({ error: 'Expected a JSON invitation request.' }, 415);
  }
  try {
    const { token } = await readJSON(request, z.object({ token: capability }).strict(), 256);
    const { data, error } = await createPublicDatabase().rpc('redeem_interview_invitation', {
      p_interview_id: interview_id, p_token: token,
    });
    if (error) throw error;
    if (data?.status !== 'ok') return denied(data?.status);

    const response = NextResponse.json(data.interview, { headers: { 'Cache-Control': 'no-store' } });
    response.cookies.set(credentialCookie, data.session, {
      httpOnly: true, sameSite: 'strict', secure: process.env.NODE_ENV === 'production',
      expires: new Date(data.expiresAt), path: `/api/interview/${interview_id}`,
    });
    return response;
  } catch (error) {
    return apiError(error, 'Could not redeem this invitation.');
  }
}
