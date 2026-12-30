# LLM workflows

## Dependencies and provider boundary

The application pins `@langchain/core` **1.3.3**. It provides chat prompts, messages, and runnable composition. Its published manifest accepts Node 20 and Zod 3.25.76. The project keeps its existing OpenAI SDK for OpenRouter Chat Completions and its existing Zod version. The npm lockfile added 11 entries, including LangChain Core, without changing existing package versions.

The OpenRouter model is an injectable chat runnable. The SDK uses an explicit timeout, bounded output tokens, and a configurable model and temperature. SDK retries are disabled. The workflow allows one extra dispatch per stage after a transient error or invalid output. The second attempt supplies a fixed corrective instruction. Each request has a 45-second deadline, including all its stages. Missing credentials and permanent provider errors fail without a mock substitution.

- [LangChain Core 1.3.3 package](https://www.npmjs.com/package/@langchain/core/v/1.3.3)
- [LangChain Core prompt and Runnable APIs](https://reference.langchain.com/javascript/langchain-core)
- [OpenRouter Chat Completions API](https://openrouter.ai/docs/api_reference/overview)

## LCEL stages

| Prompt | Version | Input | Validated output |
| --- | --- | --- | --- |
| `recruiter.job-requirements` | 2.0.0 | Job title and numbered job text blocks | Exact job excerpts with technical, behavioral, or other categories, alongside quoted ambiguities |
| `recruiter.resume-evidence` | 2.0.0 | Job blocks and selected resume blocks | Paired job and resume excerpts with offsets, plus job topics to clarify |
| `recruiter.interview-plan` | 2.0.0 | Validated requirements, checked resume excerpts, types, and duration | Questions with internal requirement and evidence references, projected to the existing editable question shape |
| `recruiter.interview-observations` | 2.0.0 | Numbered, speaker-labelled transcript turns | Observations with verified candidate excerpts or an explicit insufficient-evidence result |

The stages use `ChatPromptTemplate`, `RunnableLambda`, `RunnablePassthrough.assign`, and `.pipe()`. A job-based plan runs extraction followed by planning. The Resume Match screen runs evidence extraction once. When the recruiter proceeds, the server checks the returned quotes and offsets against the submitted documents before reusing them. An older client that provides resume text without reviewed evidence runs an evidence stage during preparation.

The system message contains instructions. The final user message contains serialized source data. Small, separate synthetic example messages demonstrate technical, behavioral, and project questions, source evidence, unsupported claims, and unclear or insufficient information. The tests can run the same pipeline with examples disabled. Model outputs are projected to the existing question, resume review, and observation formats after validation. Publication accepts the reviewed question list and excludes source evidence payloads.

## Context and output checks

- The job description is read in bounded blocks with stable IDs. A requirement retains its exact source wording. Unclear or conflicting statements are passed to planning separately as ambiguity.
- Resume blocks are selected locally by overlap with job terms, with stable source order after selection. Up to 6,400 resume characters are sent. This is lightweight context preparation in memory. Text omitted by the budget is outside the analysis.
- Common email, phone, and URL patterns are masked in model input. The server checks exact excerpts against the block shown to the model and maps them to zero-based UTF-16 offsets in the normalized submission. This is a contact-pattern filter. Source authors should still limit what they submit.
- Planning receives checked excerpts and the approved interview settings. Source validation checks references and exact wording. It cannot establish the truth of a resume claim or prove that every generated statement follows from the excerpt.
- Observations verify that quotes came from the cited candidate turn. Live observation submission stays disabled pending trusted transcripts and durable attempts.
- The JSON context is limited to 27,000 characters, formatted prompt contents to 33,000, and raw response text to 20,000. Existing input and provider token limits also apply. Questions must use selected types, cite known references, fit the duration cap, and avoid normalized duplicates.
- Prompts request one JSON object. The parser accepts a complete object or a single JSON code fence, then applies strict Zod schemas and application evidence checks. Provider-enforced JSON schema is left disabled because support depends on the routed model and was outside synthetic verification.

## Diagnostics and synthetic verification

Set `OPENROUTER_DIAGNOSTICS=true` to enable server-side counters. Records contain the prompt ID and version, configured model ID, attempt, validation status, character counts, elapsed time, and token usage only when the provider reports it. The private workflow rejects ambient LangChain tracing and verbose callback settings. OpenAI SDK transport logging is disabled.

Use the README's offline development command, sign in as the demo recruiter, review a synthetic resume, then generate and edit questions. Offline mode injects a deterministic chat runnable into the same LCEL pipeline. The resume, voice, and observation workflows continue to use synthetic data.

```sh
npm test
npm run lint
NEXT_TELEMETRY_DISABLED=1 npm run build
node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON tests/phase2-metrics.mjs
```

The HTTP smoke suite exercises compatible API responses, reuse of reviewed evidence, rejection of modified offsets, and production mock isolation. The local Supabase and native PostgreSQL procedures are in the [Phase 1B runbook](database-security.md).

### Local fixture comparison

The following results came from 100 timed in-process iterations per configuration on Node 20.20.2, using deterministic model fixtures and excluding network latency. Prompt size counts message content characters. The first row uses the Phase 1A question prompt and a one-call adapter comparator.

| JD-only configuration | Dispatches | Prompt characters | Median local time |
| --- | ---: | ---: | ---: |
| Direct adapter comparator | 1 | 764 | 0.007 ms |
| LCEL, zero-shot | 2 | 2,745 | 0.542 ms |
| LCEL, few-shot | 2 | 3,972 | 0.420 ms |

The job extraction and planning stages received 181 and 364 context characters in both runs. Reviewed-resume preparation validated one excerpt and used three dispatches across resume analysis, requirement extraction, and planning. Both prompting configurations passed validation and produced the same deterministic output. The measured timings are local samples. They provide no measure of hosted inference latency, model accuracy, or the effect of few-shot prompting on model quality.

## Phase 3 integration

The [Phase 3 guide](agent-orchestration.md) describes how the API now invokes these chains through request-scoped LangGraph workflows. The original direct LCEL execution remains available for synthetic comparisons and regression checks.
