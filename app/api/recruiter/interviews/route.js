import { apiError, apiJSON, RequestError, readJSON, requireRecruiterSession } from '@/lib/api';
import { interviewListFields, publicationSchema } from '@/lib/recruiterRecords';

import { questionListIssue, settingsIssue } from '@/lib/interviewSettings';

export async function GET(request) {
  try {
    const session = await requireRecruiterSession(request);
    if (!session) return apiJSON({ error: 'Offline mode uses browser storage.' }, 403);
    const recent = new URL(request.url).searchParams.get('limit') === '6';
    let query = session.db.from('interviews').select(interviewListFields).order('created_at', { ascending: false });
    if (recent) query = query.limit(6);
    const { data, error } = await query;
    if (error) throw error;
    return apiJSON({ interviews: data });
  } catch (error) {
    return apiError(error, 'Could not load interviews.');
  }
}

export async function POST(request) {
  try {
    const session = await requireRecruiterSession(request);
    if (!session) return apiJSON({ error: 'Offline mode uses browser storage.' }, 403);
    const { interviewId, ...data } = await readJSON(request, publicationSchema, 65_536);
    const issue = settingsIssue(data.duration, data.settings) ?? questionListIssue(data.settings, data.questionList);
    if (issue) throw new RequestError(400, issue);
    // Keep PostgREST's mutation response minimal. A representation can require SELECT on private columns.
    const { count, error } = await session.db.from('interviews').upsert(
      { ...data, interview_id: interviewId },
      { onConflict: 'interview_id', ignoreDuplicates: true, count: 'exact' },
    );
    if (error) throw error;
    if (count !== 1) {
      const existing = await session.db.from('interviews').select('interview_id')
        .eq('interview_id', interviewId).maybeSingle();
      if (existing.error) throw existing.error;
      if (!existing.data) return apiJSON({ error: 'Could not publish this interview.' }, 409);
    }
    return apiJSON({ interview_id: interviewId }, count === 1 ? 201 : 200);
  } catch (error) {
    return apiError(error, 'Could not publish this interview.');
  }
}
