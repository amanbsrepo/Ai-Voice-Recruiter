import {
  BriefcaseBusinessIcon,
  Calendar,
  Code2Icon,
  Component,
  FileSearch,
  LayoutDashboard,
  List,
  Puzzle,
  Settings,
  User2Icon,
  WalletCards,
} from "lucide-react";

export const SideBarOptions = [
  {
    name: "Dashboard",
    icon: LayoutDashboard,
    path: "/dashboard",
  },
  {
    name: "Resume-Match",
    icon: FileSearch,
    path: "/resume-match",
  },
  {
    name: "Scheduled-Interview",
    icon: Calendar,
    path: "/scheduled-interview",
  },
  {
    name: "All-Interview",
    icon: List,
    path: "/all-interview",
  },
  {
    name: "Billing",
    icon: WalletCards,
    path: "/billing",
  },
  {
    name: "Settings",
    icon: Settings,
    path: "/settings",
  },
];

export const InterviewType = [
  {
    title: "Technical",
    icon: Code2Icon,
  },

  {
    title: "Behavioral",
    icon: User2Icon,
  },

  {
    title: "Experience",
    icon: BriefcaseBusinessIcon,
  },

  {
    title: "Problem Solving",
    icon: Puzzle,
  },

  {
    title: "Leadership",
    icon: Component,
  }
];





export const QUESTIONS_PROMPT = `
You are an expert technical interviewer.
Based on the following inputs, generate a well-structured list of high-quality interview questions:

Job Title: {{jobTitle}}
Job Description: {{jobDescription}}
Interview Duration: {{duration}}
Interview Type: {{type}}

📝 Your task:
- Analyze the job description to identify key responsibilities, required skills, and expected experience.
- Generate a list of interview questions depending on the interview duration.
- Adjust the number and depth of questions to match the interview duration.
- Ensure the questions match the tone and structure of a real-life {{type}} interview.

⚠️ Important:
- Return ONLY valid JSON (no markdown, no explanations, no extra text).
- Do not include "interviewQuestions =" in the output.
- Use the exact schema below:

{
  "interviewQuestions": [
    {
      "question": "string",
      "type": "Technical | Behavioral | Experience | Problem Solving | Leadership"
    }
  ]
}

🎯 The goal is to create a structured, relevant, and time-optimized interview plan for a {{jobTitle}} role.
`;


// Used when an interview is created "according to resume"
export const RESUME_QUESTIONS_PROMPT = `
You are an expert interviewer preparing a PERSONALISED interview for one specific candidate.

Job Title: {{jobTitle}}
Job Description: {{jobDescription}}
Interview Duration: {{duration}}
Interview Type: {{type}}

Candidate resume:
"""
{{resume}}
"""

Resume vs job analysis:
- Skills that match the job: {{matchedSkills}}
- Skills missing / not evidenced on the resume: {{missingSkills}}

📝 Your task:
- Ask about the candidate's REAL projects, companies, tools and achievements named in the resume (verify depth, ask "how" and "why").
- Probe the missing skills fairly (ask how they would approach them), without being hostile.
- Also cover the key requirements from the job description.
- Match the tone and structure of a real-life {{type}} interview.
- Adjust the number and depth of questions to the interview duration (roughly one question per 3 minutes).
- Do not invent facts that are not in the resume.

⚠️ Important:
- Return ONLY valid JSON (no markdown, no explanations, no extra text).
- Use the exact schema below:

{
  "interviewQuestions": [
    {
      "question": "string",
      "type": "Technical | Behavioral | Experience | Problem Solving | Leadership"
    }
  ]
}
`;


// Used by the Resume Match page
export const RESUME_MATCH_PROMPT = `
You are an expert technical recruiter. Compare the candidate's resume with the job and judge how good a fit the candidate is.

Job Title: {{jobTitle}}
Job Description:
"""
{{jobDescription}}
"""

Candidate resume:
"""
{{resume}}
"""

Rules:
- Use ONLY evidence that is present in the resume. Never invent skills, companies or years of experience.
- "matchScore" is an integer 0-100 (85+ strong fit, 65-84 good fit, 45-64 partial fit, below 45 weak fit).
- "matchedSkills": skills/technologies/requirements from the job that the resume clearly shows (max 12).
- "missingSkills": important requirements from the job that the resume does not show (max 10).
- "strengths" and "gaps": short, specific sentences (max 4 each).
- "candidateName" and "candidateEmail": copy from the resume, or use an empty string if not found.

⚠️ Return ONLY valid JSON (no markdown, no explanations, no extra text) in exactly this schema:

{
  "candidateName": "string",
  "candidateEmail": "string",
  "matchScore": 0,
  "summary": "2-3 sentences explaining the score",
  "matchedSkills": ["string"],
  "missingSkills": ["string"],
  "strengths": ["string"],
  "gaps": ["string"],
  "experienceLevel": "e.g. Fresher / 2 years / Senior",
  "recommendation": "one sentence: should this candidate be interviewed and why"
}
`;



// export const FEEDBACK_PROMPT = `{{conversation}}
// Depends on this Interview Conversation between assistant and user,
// Give me feedback for user interview. Give me rating out of 10 for Technical Skills,
// Communication, Problem Solving, Experience. Also give me summery in 3 lines
// about the interview and one line to let me know whether is recommanded
// for hire or not with msg. Give me response in JSON format only, no markdown code blocks.
// Important :Return ONLY valid JSON (no markdown,no code blocks,no extra text before or after,no explanation,no nothing else)
// Do not include \`\`\`json or \`\`\` markers. Return pure JSON only.
// {
//    "feedback":{
//       "rating":{
//          "techicalSkills":5,
//          "communication":6,
//          "problemSolving":4,
//          "experince":7
//       }
//    },
//    "summery":"First line. Second line. Third line.",
//    "Recommendation":"",
//    "RecommendationMsg":""
// }
//    Remember: Return ONLY the JSON object, nothing else.

// `


export const FEEDBACK_PROMPT=`{{conversation}}

Based on this Interview Conversation between assistant and user, provide feedback for the user's interview performance.

Give me ratings out of 10 for:
- Technical Skills
- Communication
- Problem Solving  
- Experience

Also provide:
- A summary in 3 lines about the interview
- A recommendation on whether to hire or not with a message

⚠️ Important: Return ONLY valid JSON (no markdown, no code blocks, no extra text before or after, no explanations).
Do not include \`\`\`json or \`\`\` markers. Return pure JSON only.

Use this exact format:
{
  "feedback": {
    "rating": {
      "technicalSkills": 5,
      "communication": 6,
      "problemSolving": 4,
      "experience": 7
    }
  },
  "summary": "First line. Second line. Third line.",
  "recommendation": "Yes" or "No",
  "recommendationMsg": "Your recommendation message here"
}

Remember: Return ONLY the JSON object, nothing else.`