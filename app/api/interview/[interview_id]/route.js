import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';

export async function GET(_request, { params }) {
  const { interview_id } = await params;
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!supabaseUrl || !serviceRoleKey) {
    return NextResponse.json(
      { error: 'Interview lookup is not configured on the server.' },
      { status: 500 }
    );
  }

  try {
    const supabase = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data, error } = await supabase
      .from('interviews')
      .select('*')
      .eq('interview_id', interview_id)
      .maybeSingle();

    if (error) {
      console.error('Interview lookup failed:', error.message, error.code);
      const message = error.code === 'PGRST205' || error.code === '42P01'
        ? "The 'interviews' table is missing in Supabase. Run supabase/schema.sql in the SQL Editor."
        : 'Could not load this interview.';
      return NextResponse.json({ error: message }, { status: 500 });
    }
    if (!data) {
      return NextResponse.json({ error: 'Interview not found.' }, { status: 404 });
    }

    // Only send what the candidate page needs
    const {
      interview_id: id, jobPosition, jobDescription, duration, type, questionList,
      userEmail, candidateName, candidateEmail, resumeText,
    } = data;

    return NextResponse.json(
      { interview_id: id, jobPosition, jobDescription, duration, type, questionList, userEmail, candidateName, candidateEmail, resumeText },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (error) {
    console.error('Interview lookup failed:', error?.message || error);
    return NextResponse.json({ error: 'Could not load this interview.' }, { status: 500 });
  }
}
