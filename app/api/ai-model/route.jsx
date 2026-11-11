import { QUESTIONS_PROMPT, RESUME_QUESTIONS_PROMPT } from "@/services/Constants";
import { NextResponse } from "next/server";
import { askAIForJSON, fillPrompt } from "@/lib/ai";

const ALLOWED_TYPES = ["Technical", "Behavioral", "Experience", "Problem Solving", "Leadership"];

const normalizeType = (t) =>
  ALLOWED_TYPES.find((a) => String(t || "").toLowerCase().includes(a.toLowerCase())) || "Technical";

const listText = (v) => (Array.isArray(v) && v.length ? v.join(", ") : "None");

export async function POST(req) {
  try {
    const { jobPosition, jobDescription, duration, type, resume, matchedSkills, missingSkills } = await req.json();

    if (!jobPosition || !jobDescription || !duration) {
      return NextResponse.json({ error: "Job position, description and duration are required." }, { status: 400 });
    }

    const base = {
      jobTitle: jobPosition,
      jobDescription,
      duration,
      type: Array.isArray(type) ? type.join(", ") : type || "Technical",
    };

    // With a resume -> personalised questions, otherwise the normal prompt
    const prompt = resume
      ? fillPrompt(RESUME_QUESTIONS_PROMPT, {
          ...base,
          resume: String(resume).slice(0, 8000),
          matchedSkills: listText(matchedSkills),
          missingSkills: listText(missingSkills),
        })
      : fillPrompt(QUESTIONS_PROMPT, base);

    const parsed = await askAIForJSON(prompt, {
      validate: (o) => Array.isArray(o?.interviewQuestions) && o.interviewQuestions.some((q) => q?.question),
    });

    const interviewQuestions = parsed.interviewQuestions
      .filter((q) => q?.question)
      .map((q) => ({ question: String(q.question).trim(), type: normalizeType(q.type) }));

    return NextResponse.json({
      interviewQuestions,
      // kept for backward compatibility with older client code
      content: JSON.stringify({ interviewQuestions }),
    });
  } catch (e) {
    console.error("Question generation failed:", e?.message || e);
    return NextResponse.json(
      { error: e?.message || "Could not generate questions. Please try again." },
      { status: 500 }
    );
  }
}
