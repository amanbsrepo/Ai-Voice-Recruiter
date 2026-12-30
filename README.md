# AI Voice Recruiter

[![Verify](https://github.com/amanbsrepo/Ai-Voice-Recruiter/actions/workflows/verify.yml/badge.svg)](https://github.com/amanbsrepo/Ai-Voice-Recruiter/actions/workflows/verify.yml)

> [!IMPORTANT]
> **Live site: https://ai-voice-recruiter-nine.vercel.app** opens with two choices:
>
> - **Sign in as demo recruiter** needs no account or API key. You can match your own resume against a job description, create an interview, answer it by typing or speaking, and read a report that quotes your answers. The demo writes its questions from templates and does not call an AI model.
> - **Login with Google** is the full version, with AI-written questions and saved interviews. Any Google account can sign in. It uses a free AI model with a shared request limit, so writing questions can pause when the site is busy. The AI voice call is not available on the live site.
>
> **To use the full version yourself, including the AI voice call, clone this repository and add your own API keys.** [Run the full version](#run-the-full-version) lists each key and where to get it.

An interview platform for recruiters. It plans questions from a job description and an optional resume, runs a voice interview, and drafts a report in which every observation points to something the candidate said.

The AI does not decide who gets hired. It drafts questions and reports, and the recruiter approves them.

## The problem

First-round interviews take a lot of recruiter time. Many AI screening tools answer that with a score nobody can check. This project takes a different approach:

- Each question is tied to a line in the job description.
- The resume match lists every skill it counted, so the percentage can be checked.
- Each report observation quotes the candidate's own turn in the transcript.
- A draft that cannot be backed by a quote is rejected.

## Features

- **Question planning.** Choose experience level, difficulty, duration, interview type, and question count, then edit every question before publishing.
- **Resume match.** Upload a PDF, DOCX, or TXT file and see a match percentage, the job skills the resume shows, and the ones it does not.
- **Candidate invitations.** Each link is single-use and expires.
- **Voice interview.** Vapi runs the call. The server controls the current question and allows limited follow-ups.
- **Recruiter approval.** Approve a draft, choose different evidence, or discard it.
- **Private data per recruiter.** PostgreSQL row-level security keeps recruiters apart.

| Plan questions | Match a resume |
| --- | --- |
| ![Editable interview questions](screenshots/questions.jpg) | ![Match percentage with found and missing skills](screenshots/resume-match.jpg) |

| Take the interview | Read the report |
| --- | --- |
| ![Answering an interview question by typing or speaking](screenshots/interview.jpg) | ![Observation with a transcript quote](screenshots/report.jpg) |

The screenshots show the demo with sample data.

## Architecture

```mermaid
flowchart TD
    A[Job description and resume] --> S[LangGraph supervisor]
    S --> J[Job worker]
    S --> R[Resume worker]
    J --> P[Question planner]
    R --> P
    P --> E[Recruiter edits and publishes]
    E --> V[Voice interview]
    V --> O[Observation worker]
    O --> C[Quote check]
    C --> H{Recruiter review}
    H -->|approve| F[Published report]
    H -->|revise| O
```

1. The supervisor is plain code, so routing costs no model calls. The job and resume workers can run in parallel.
2. Every model reply is checked against a Zod schema and the source text. An invalid reply gets one retry, then a clear error.
3. In tool mode, the planner can look up job and resume excerpts through native tool calls, within a fixed budget.
4. Voice callbacks are signed with HMAC. Repeated callbacks do not create duplicate records.
5. The resume match is plain code. It looks for each skill named in the job description, including common alternative names, and gives every skill equal weight.
6. The report graph pauses at a LangGraph interrupt. Its state is saved in PostgreSQL, so a review can continue after a server restart.

## Tech stack

| Part | Tools |
| --- | --- |
| Web app | Next.js 15, React 19, Tailwind CSS, Radix UI |
| Agents | LangGraph.js, LangChain.js, Zod |
| Models | OpenRouter, with a free Nemotron model for question planning |
| Voice | Vapi Web SDK |
| Data and sign-in | Supabase Auth, PostgreSQL with row-level security |
| Testing | Node test runner, ESLint, GitHub Actions |

## Run the demo locally

You need Node.js 22.14 or newer. The demo needs no API keys.

```bash
git clone https://github.com/amanbsrepo/Ai-Voice-Recruiter.git
cd Ai-Voice-Recruiter
npm ci
NEXT_PUBLIC_DEMO_MODE=true npm run dev
```

Open http://localhost:3000/auth and choose **Sign in as demo recruiter**. Then:

1. Create an interview and edit the questions.
2. Open the interview link in the same browser and answer each question by typing or speaking.
3. Finish the interview, choose **Open the report**, then **View Report**.

Demo data stays in your browser. A demo visitor cannot reach the interviews of a signed-in recruiter.

## Run the full version

Clone the repository, copy `.env.example` to `.env.local`, and fill in these values. Keep the file private.

| Setting | Needed for | Where to get it |
| --- | --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | Sign-in and database | Supabase project settings |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Sign-in and database | Supabase project settings, API keys |
| `OPENROUTER_API_KEY` | AI-written questions | [openrouter.ai](https://openrouter.ai/keys). The default model is free. |
| `RECRUITER_EMAILS` | Optional. Limits who can sign in | Your own list of emails, separated by commas |
| `NEXT_PUBLIC_VAPI_PUBLIC_KEY` | AI voice call | [Vapi dashboard](https://dashboard.vapi.ai), public API keys |
| `NEXT_PUBLIC_VAPI_ASSISTANT_ID` | AI voice call | The assistant you create in Vapi |

1. Apply the files in `supabase/migrations` in order. The [database guide](docs/database-security.md) explains how.
2. Turn on Google under **Authentication → Providers** in Supabase, with your own Google OAuth client.
3. Run `npm run dev` and sign in with Google. Set `NEXT_PUBLIC_DEMO_MODE=true` to offer the demo on the same page.
4. For a voice call without a report, follow the [Vapi guide](docs/vapi-setup.md) and set `VOICE_STAGE4_LIVE_TEST=true`.
5. For a voice call with a report, follow the [live voice guide](docs/live-voice-workflow.md). It lists the extra `VOICE_STAGE5_*` settings. Set `stagingRef` in `lib/voice/liveConfig.js` to your own Supabase project first.

Vapi charges for calls. Two test calls of about two minutes and 90 seconds cost $0.13 and $0.11 in December 2026. The report can use a local [Ollama](https://ollama.com) model, `qwen3:8b`, which needs no key.

### Deploy

Deploy the repository to a Next.js host such as Vercel with the Supabase and OpenRouter values. Set `NEXT_PUBLIC_DEMO_MODE=true` to offer the demo, and `RECRUITER_EMAILS` to limit Google sign-in. In Supabase, add the site's `/auth` address to the redirect URLs.

## Tests

```bash
npm test
npm run lint
bash tests/postgres/run.sh
npm run eval:phase9 -- --format markdown
```

GitHub Actions runs these checks, builds the demo, and tests its pages and API. The database tests need a local PostgreSQL installation. They cover recruiter isolation, invitations, voice attempts, checkpoints, and review recovery.

## Results

The evaluation has 34 made-up cases with fixed model replies, some of them deliberately wrong. It measures whether the workflow catches bad output.

| Check | First version | Current |
| --- | ---: | ---: |
| Unsupported observations that reached the report | 3 of 3 | 0 of 3 |
| Unsupported resume claims accepted | 1 of 2 | 0 of 2 |
| Personal details that reached a prompt | 4 of 4 | 0 of 4 |
| Quotes that match the transcript | 6 of 6 | 6 of 6 |
| Job requirements found | 12 of 14 | 12 of 14 |
| Expected topics covered by questions | 8 of 9 | 5 of 9 |

Topic coverage fell because the stricter checks now reject two unsafe plans completely. These numbers describe the safety checks, not the accuracy of a live model. The [full results](docs/interview-settings-and-results.md) list every metric.

## Limits

- Real voice calls work only in local development, against one approved staging project. On the live site, the demo uses typed or spoken answers instead of a call.
- The evaluation does not measure live model quality, speech recognition, or fairness across groups.
- The resume match knows about 100 common skills. It does not judge years of experience or how well someone knows a skill.
- Masking of personal details uses rules and can miss some cases.
- Scanned PDFs without text are not supported. Files are limited to 5 MB and 25 pages.
- Emails are drafted, not sent.

## Project structure

```text
app/            pages and API routes
lib/agents/     LangGraph workflows, tools, and checkpoints
lib/ai/         prompts, chains, and output checks
lib/voice/      call protocol, callbacks, and voice tools
supabase/       database migrations and policies
evaluations/    test cases, metrics, and recorded results
tests/          unit, database, and HTTP tests
docs/           detailed guides
```

More detail is in the [documentation index](docs/README.md).
