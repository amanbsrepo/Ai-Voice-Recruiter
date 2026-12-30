import { offlineMode } from '@/lib/offline';
import { interviewListFields, reportFields } from '@/lib/recruiterRecords';
import { recruiterHeaders, supabase } from './supabaseClient';

export async function recruiterRequest(path, { method = 'GET', body, signal } = {}) {
  const headers = await recruiterHeaders();
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const response = await fetch(path, {
    method, headers, signal, cache: 'no-store',
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error('Recruiter request failed.');
  return response.json();
}

const api = '/api/recruiter/interviews';

export async function listInterviews(email, limit) {
  if (offlineMode) {
    let query = supabase.from('interviews').select(interviewListFields)
      .eq('userEmail', email).order('created_at', { ascending: false });
    if (limit) query = query.limit(limit);
    const { data, error } = await query;
    if (error) throw error;
    return data ?? [];
  }
  const { interviews } = await recruiterRequest(api + (limit ? `?limit=${limit}` : ''));
  return interviews;
}

export async function interviewDetails(interviewId, email) {
  if (offlineMode) {
    const { data, error } = await supabase.from('interviews').select(reportFields)
      .eq('interview_id', interviewId).eq('userEmail', email).maybeSingle();
    if (error) throw error;
    return data;
  }
  const data = await recruiterRequest(`${api}/${interviewId}`);
  return data?.interview ?? null;
}

export async function publishInterview(payload) {
  if (!offlineMode) {
    const result = await recruiterRequest(api, { method: 'POST', body: payload });
    return result?.interview_id === payload.interviewId;
  }
  const { data: auth, error: authError } = await supabase.auth.getUser();
  if (authError || !auth?.user?.email) return false;

  const { interviewId, ...row } = payload;
  const { data, error } = await supabase.from('interviews').upsert({
    ...row, interview_id: interviewId, userEmail: auth.user.email,
  }, { onConflict: 'interview_id', ignoreDuplicates: true }).select('interview_id').maybeSingle();
  if (error) return false;
  if (data) return true;
  return Boolean(await interviewDetails(interviewId, auth.user.email));
}

export async function deleteOwnedInterview(interviewId) {
  if (!offlineMode) {
    const result = await recruiterRequest(`${api}/${interviewId}`, { method: 'DELETE' });
    return result?.interview?.interview_id === interviewId;
  }
  const { data: auth, error: authError } = await supabase.auth.getUser();
  if (authError || !auth?.user?.email) return false;

  const { data, error } = await supabase.from('interviews').delete()
    .eq('interview_id', interviewId).eq('userEmail', auth.user.email)
    .select('interview_id').maybeSingle();
  return !error && data?.interview_id === interviewId;
}

export function invitationRequest(interviewId, options) {
  return recruiterRequest(`${api}/${interviewId}/invitations`, options);
}
