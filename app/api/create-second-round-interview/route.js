import { NextResponse } from "next/server";
import { createClient } from '@supabase/supabase-js';
import { v4 as uuidv4 } from 'uuid';

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

// Create a Supabase client with service role key for server-side operations
const supabase = createClient(supabaseUrl, supabaseServiceKey);

export async function POST(req) {
  try {
    const { originalInterviewId, candidateEmail, candidateName, jobPosition, jobDescription, duration, type, questionList, recruiterEmail } = await req.json();

    if (!originalInterviewId || !candidateEmail || !candidateName) {
      return NextResponse.json(
        { error: "Missing required fields: originalInterviewId, candidateEmail, candidateName" },
        { status: 400 }
      );
    }

    // Get the original interview details if not provided
    let interviewData = {
      jobPosition: jobPosition || 'Second Round Interview',
      jobDescription: jobDescription || 'Second round interview for selected candidate',
      duration: duration || '30 Min',
      type: type || 'Technical',
      questionList: questionList || [],
    };

    // If we need to fetch from original interview
    if (!jobPosition || !questionList) {
      const { data: originalInterview, error: fetchError } = await supabase
        .from('interviews')
        .select('*')
        .eq('interview_id', originalInterviewId)
        .single();

      if (!fetchError && originalInterview) {
        interviewData = {
          jobPosition: originalInterview.jobPosition || 'Second Round Interview',
          jobDescription: originalInterview.jobDescription || 'Second round interview for selected candidate',
          duration: originalInterview.duration || '30 Min',
          type: originalInterview.type || 'Technical',
          questionList: originalInterview.questionList || [],
        };
      }
    }

    // Generate new interview ID for second round
    const secondRoundInterviewId = uuidv4();

    // Create second round interview
    const { data: newInterview, error: insertError } = await supabase
      .from('interviews')
      .insert([
        {
          ...interviewData,
          userEmail: recruiterEmail,
          interview_id: secondRoundInterviewId,
          isSecondRound: true,
          originalInterviewId: originalInterviewId,
          candidateEmail: candidateEmail,
          candidateName: candidateName,
        },
      ])
      .select()
      .single();

    if (insertError) {
      console.error('Error creating second round interview:', insertError);
      return NextResponse.json(
        { error: insertError.message || "Failed to create second round interview" },
        { status: 500 }
      );
    }

    // Generate the interview URL
    const baseUrl = (process.env.NEXT_PUBLIC_HOST_URL || 'http://localhost:3000').replace(/\/$/, '');
    const interviewUrl = `${baseUrl}/interview/${secondRoundInterviewId}`;

    return NextResponse.json({
      success: true,
      interviewId: secondRoundInterviewId,
      interviewUrl: interviewUrl,
      interview: newInterview,
    });
  } catch (error) {
    console.error("Error creating second round interview:", error);
    return NextResponse.json(
      { error: error.message || "Failed to create second round interview" },
      { status: 500 }
    );
  }
}

