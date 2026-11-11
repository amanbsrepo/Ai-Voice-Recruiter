import { NextResponse } from "next/server";
import { RESUME_MATCH_PROMPT } from "@/services/Constants";
import { askAIForJSON, fillPrompt } from "@/lib/ai";
import { guessEmail, guessName } from "@/lib/extractResumeText";

export const runtime = "nodejs";

const asList = (v, max) =>
  (Array.isArray(v) ? v : [])
    .map((x) => String(x ?? "").trim())
    .filter(Boolean)
    .slice(0, max);

function verdictFromScore(score) {
  if (score >= 85) return "Strong Match";
  if (score >= 65) return "Good Match";
  if (score >= 45) return "Partial Match";
  return "Weak Match";
}

export async function POST(req) {
  try {
    const { resumeText, jobPosition, jobDescription } = await req.json();

    if (!resumeText || String(resumeText).trim().length < 80) {
      return NextResponse.json({ error: "Please add the resume (upload a file or paste the text)." }, { status: 400 });
    }
    if (!jobDescription || String(jobDescription).trim().length < 20) {
      return NextResponse.json({ error: "Please add the job description." }, { status: 400 });
    }

    const resume = String(resumeText).trim().slice(0, 12000);

    const prompt = fillPrompt(RESUME_MATCH_PROMPT, {
      jobTitle: jobPosition || "Not specified",
      jobDescription: String(jobDescription).trim().slice(0, 6000),
      resume,
    });

    const raw = await askAIForJSON(prompt, {
      validate: (o) => o && o.matchScore !== undefined && !Number.isNaN(Number(o.matchScore)),
    });

    const matchScore = Math.max(0, Math.min(100, Math.round(Number(raw.matchScore))));

    const result = {
      candidateName: String(raw.candidateName || "").trim() || guessName(resume),
      candidateEmail: String(raw.candidateEmail || "").trim() || guessEmail(resume),
      matchScore,
      verdict: verdictFromScore(matchScore),
      summary: String(raw.summary || "").trim(),
      matchedSkills: asList(raw.matchedSkills, 12),
      missingSkills: asList(raw.missingSkills, 10),
      strengths: asList(raw.strengths, 4),
      gaps: asList(raw.gaps, 4),
      experienceLevel: String(raw.experienceLevel || "").trim(),
      recommendation: String(raw.recommendation || "").trim(),
    };

    return NextResponse.json(result);
  } catch (e) {
    console.error("Resume match failed:", e?.message || e);
    return NextResponse.json({ error: e?.message || "Could not analyse the resume. Please try again." }, { status: 500 });
  }
}
