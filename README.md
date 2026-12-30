# AI Voice Recruiter

[![Verify](https://github.com/amanbsrepo/Ai-Voice-Recruiter/actions/workflows/verify.yml/badge.svg)](https://github.com/amanbsrepo/Ai-Voice-Recruiter/actions/workflows/verify.yml)

An interview platform for recruiters. It plans questions from a job description and an optional resume, runs a voice interview, and drafts a report in which every observation points to something the candidate said.

The AI does not score candidates or decide who gets hired. It drafts, and the recruiter approves.

## The problem

First-round interviews take a lot of recruiter time. Many AI screening tools answer that with a score nobody can check. This project takes a different approach:

- Each question is tied to a line in the job description.
- Resume findings show the exact resume text beside the job requirement.
- Each report observation quotes the candidate's own turn in the transcript.
- A draft that cannot be backed by a quote is rejected.

## Features

- **Question planning.** Choose experience level, difficulty, duration, interview type, and question count, then edit every question before publishing.
- **Resume review.** Upload a PDF, DOCX, or TXT file and see the matching excerpts.
- **Candidate invitations.** Each link is single-use and expires.
- **Voice interview.** Vapi runs the call. The server controls the current question and allows limited follow-ups.
- **Recruiter approval.** Approve a draft, choose different evidence, or discard it.
- **Private data per recruiter.** PostgreSQL row-level security keeps recruiters apart.

| Plan questions | Review resume evidence |
| --- | --- |
| ![Editable interview questions](screenshots/questions.jpg) | ![Resume text beside the job requirement](screenshots/resume-evidence.jpg) |

| Take the interview | Read the report |
| --- | --- |
| ![Simulated interview session](screenshots/interview.jpg) | ![Observation with a transcript quote](screenshots/report.jpg) |

The screenshots show the demo, which uses sample data and a simulated call.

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
5. The report graph pauses at a LangGraph interrupt. Its state is saved in PostgreSQL, so a review can continue after a server restart.

## Tech stack

| Part | Tools |
| --- | --- |
| Web app | Next.js 15, React 19, Tailwind CSS, Radix UI |
| Agents | LangGraph.js, LangChain.js, Zod |
| Models | OpenRouter, with a free Nemotron model for question planning |
| Voice | Vapi Web SDK |
| Data and sign-in | Supabase Auth, PostgreSQL with row-level security |
| Testing | Node test runner, ESLint, GitHub Actions |

## Run it locally

You need Node.js 22.14 or newer. The demo needs no API keys.

```bash
git clone https://github.com/amanbsrepo/Ai-Voice-Recruiter.git
cd Ai-Voice-Recruiter
npm ci
NEXT_PUBLIC_DEMO_MODE=true npm run dev
```

Open http://localhost:3000/auth and choose **Sign in as demo recruiter**. Then:

1. Create an interview and edit the questions.
2. Open the interview link in the same browser and join the simulated call.
3. End the call, then open **Scheduled-Interview → View Details → View Report**.

Demo data stays in your browser. Demo mode turns itself off when a Supabase URL is configured, so it cannot bypass sign-in on a real deployment.

### Use real services

Copy `.env.example` to `.env.local`, add your Supabase and OpenRouter values, and apply the files in `supabase/migrations` in order. The [database guide](docs/database-security.md) explains the setup. Real voice calls need the extra steps in the [live voice guide](docs/live-voice-workflow.md).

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

- Real voice calls work only in local development, against one approved staging project. A hosted site runs the simulated call.
- The evaluation does not measure live model quality, speech recognition, or fairness across groups.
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
