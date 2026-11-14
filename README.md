# AI Voice Recruiter

**Live demo:** https://ai-voice-recruiter-dk56.vercel.app/

AI-driven interviews without the hassle. Recruiters create an interview from a job description (or from a candidate's resume), share a link, and the candidate takes a **live voice interview** with an AI recruiter. The AI then scores the candidate and shortlists the good ones.

![Dashboard](screenshots/dashboard.png)

## Features

- **Google login** (Supabase Auth)
- **Create AI interviews**: job position + description + duration + interview type -> AI generates the questions
- **Shareable interview link**: copy, open, or share via Email / WhatsApp
- **Live voice interview** with an AI recruiter (Vapi), with timer and mute control
- **Resume Match**: upload a resume (PDF / DOCX / TXT) and a job description -> match %, matched / missing skills, strengths and gaps
- **Interview according to resume**: personalised questions from the candidate's real projects and the missing skills
- **AI feedback** after every interview (ratings, summary, recommendation) saved to the database
- **Auto shortlisting** with an email to the candidate, and **second-round interviews**
- Recruiter dashboard: all interviews, candidate count, candidate feedback

## Tech stack

| Area | Tools |
| --- | --- |
| App | Next.js 15, React, Tailwind CSS, shadcn/ui |
| Database + Auth | Supabase (PostgreSQL, Google OAuth) |
| Voice | Vapi (`@vapi-ai/web`) |
| LLM | OpenRouter (OpenAI SDK) |
| Email | Nodemailer |
| Resume parsing | `unpdf` (PDF), built-in DOCX reader |

## Screenshots

| Create interview | Generated questions |
| --- | --- |
| ![Create interview](screenshots/create_interview.png) | 

| Interview link | Resume match |
| --- | --- |
| ![Interview link](screenshots/join_interview.png) | ![Resume match](screenshots/resume_match.png) |

| Match result | Live voice interview |
| --- | --- |
| ![Match result](screenshots/match_result.png) | ![Interview](screenshots/interview_session.png) |

## Getting started

### 1. Install

```bash
git clone https://github.com/amanbsrepo/Ai-Voice-Recruiter
cd Ai-Voice-Recruiter
npm install
```

### 2. Environment variables

Create a `.env` file in the project root:

```env
NEXT_PUBLIC_SUPABASE_URL=
NEXT_PUBLIC_SUPABASE_ANON_KEY=
SUPABASE_SERVICE_ROLE_KEY=
NEXT_PUBLIC_VAPI_PUBLIC_KEY=
OPENROUTER_API_KEY=
NEXT_PUBLIC_HOST_URL=http://localhost:3000
```

Optional: `OPENROUTER_MODEL` to choose another model (default is `openrouter/free`).
Email settings are described in `EMAIL_SETUP.md`.

> Never commit `.env`. It is already listed in `.gitignore`.

### 3. Create the database tables

1. Supabase Dashboard -> **SQL Editor** -> **New query**
2. Paste everything from [`supabase/schema.sql`](supabase/schema.sql) and press **Run**

This creates `interviews`, `interview_results`, `interview-feedback`, `Recommended People` and `Users`, adds access policies and reloads the API schema cache. It is safe to run more than once. It also fixes `PGRST205: Could not find the table 'public.interviews'`.

### 4. Enable Google login

1. Google Cloud Console -> **APIs & Services -> Credentials -> Create OAuth client ID** (Web application)
2. Add this redirect URI: `https://<your-project-ref>.supabase.co/auth/v1/callback`
3. Supabase -> **Authentication -> Providers -> Google** -> enable it and paste the Client ID and Client Secret
4. Supabase -> **Authentication -> URL Configuration**: Site URL `http://localhost:3000`, Redirect URL `http://localhost:3000/**`

### 5. Run

```bash
npm run dev
```

Open http://localhost:3000

## How it works

| Page | What it does |
| --- | --- |
| `/` and `/dashboard` | Home: create interview, Resume Match, previous interviews |
| `/dashboard/create-interview` | Job details -> AI questions -> interview link |
| `/resume-match` | Resume + job description -> match score -> create interview from the resume |
| `/all-interview`, `/scheduled-interview` | All interviews and candidate results |
| `/interview/<id>` | Candidate opens the link, enters details and takes the voice interview |

### Resume Match flow

1. Upload a PDF / DOCX / TXT resume (or paste the text) and the job description.
2. The AI returns a match score, matched / missing skills, strengths and gaps.
3. Click **Create interview according to resume**, choose duration and type.
4. Questions are generated from the candidate's real projects and the missing skills.
5. Share the interview link; the candidate takes the interview and the AI scores it.

## Project structure

```
app/
  (main)/            recruiter pages (dashboard, resume-match, all/scheduled interviews)
  interview/         candidate pages (join + live voice interview)
  api/               ai-model, ai-feedback, resume-extract, resume-match, send-email, ...
lib/                 AI helper, resume text extraction, utilities
services/            constants, prompts, Supabase client
supabase/schema.sql  database schema
```
## Deployment

Deployed on Vercel. Set the same environment variables in Vercel (Project -> Settings -> Environment Variables), set `NEXT_PUBLIC_HOST_URL` to the live URL, and add the live URL in Supabase -> Authentication -> URL Configuration.

## Notes

- The interview link uses `NEXT_PUBLIC_HOST_URL`. For candidates on other devices, deploy the app (https) and set it to your live URL. The microphone needs `localhost` or https.
- The database policies in `schema.sql` are meant for development / demo. Tighten them before a public launch.
- Billing, Settings and Phone Screening are not implemented yet.