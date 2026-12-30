# Durable voice pilot

The previous voice workflow used the Vapi browser SDK or a browser-only demo. It had tab-scoped attempts, a short grace period for late transcripts, and one browser-local synthetic result. A reload could lose active state. There was no server callback, verified call-to-attempt mapping, or durable transcript.

Phase 5 adds an opt-in development pilot. Next.js uses the existing Supabase invitation session to create one PostgreSQL attempt per invitation after synthetic transcript consent. An approved question snapshot belongs to each attempt. The simulator and authenticated synthetic callbacks share the event processor, scoped tools, and transactional PostgreSQL functions. The existing LangGraph observation graph drafts a report from the finalized transcript.

```mermaid
flowchart LR
    A[Candidate invitation and consent] --> B[Durable attempt]
    B --> C[Local voice simulator]
    D[Authenticated synthetic Vapi packet] --> E[Voice event and tool processor]
    C --> E
    E --> F[PostgreSQL attempt, turns and tool receipts]
    F --> G[Authoritative report and finalization lease]
    G --> H[Existing LangGraph observation worker]
    H --> I[Evidence checks and one recruiter draft]
```

## Database lifecycle and authorization

The normal lifecycle is `created → active → awaiting_finalization → completed`. An end report can arrive before the ended status. Interruptions, failed starts, and incomplete transcripts have terminal states. Progress and stream ingestion are bounded by the configured interview duration. A missing ending or missing report has a 30-second grace period. Deadlines are evaluated when the app reads or processes an attempt.

The candidate cookie is HTTP-only, scoped to the interview API path, and checked against the original invitation and expiry on each operation. Browser mutations require the matching loopback origin. Ownership RLS and column grants protect attempt summaries. Raw transcript turns and tool receipts stay private. The scoped database worker credential is separate from callback authentication. No Supabase service-role credential is required. Attempt creation, event processing, progress, and publication use PostgreSQL transactions. Deleting the parent interview removes its pilot data.

Pilot report reads expire after seven days. The private `recruiter_private.purge_voice_data()` function deletes expired source turns, cached tool results, and quoted reports. An administrator invokes it. Phase 5 has no scheduled purge. Destroy disposable synthetic stacks after testing.

## Vapi protocol and trust boundary

Phase 5 was verified with Vapi Web SDK 2.4.0. The current browser adapter uses the [Stage 4 saved assistant configuration](vapi-setup.md) for authorized live tests. Browser events drive its UI. They have no authority to publish durable reports. [Vapi Web SDK](https://docs.vapi.ai/quickstart/web)

`POST /api/voice/vapi` verifies Vapi’s documented custom `Authorization: Bearer …` credential before parsing JSON. It checks `message.call.id` against the server-created synthetic call binding. Payload metadata and tool arguments cannot choose a candidate or interview. The pilot accepts status updates, transcript packets, end-of-call reports, and tool requests. Both documented and installed final-only transcript spellings are supported. Synthetic tests use Vapi’s `toolCallList` input and correlated `results` response. This route requires the explicit development pilot and loopback Supabase. [Vapi server authentication](https://docs.vapi.ai/server-url/server-authentication) · [Vapi server events](https://docs.vapi.ai/server-url/events)

The callback caps requests at 192,000 bytes and three tool calls and sets a three-second processing budget. Partial and filtered streaming turns are ignored. Final turns require a provider timestamp and a known speaker role. Turn identity deduplicates by attempt, source time, speaker, and text. Timed `artifact.messages` from the end report supply canonical order and attribution. Matching streaming turns keep their IDs. Plain-text transcripts, recordings, system messages, and tool artifacts are excluded. The transcript limit is 120 turns and 16,000 UTF-8 bytes. Observations require usable candidate evidence from an authoritative report. [Vapi end-of-call reports](https://docs.vapi.ai/server-url/end-of-call-report)

## Context and voice tools

| Tool | Strict arguments | Behavior |
| --- | --- | --- |
| `get_current_question` | Empty object | Returns the approved current question, topic counts, and remaining seconds |
| `get_next_question` | `{ currentQuestion: number }` | Advances after a final answer to the current topic, or returns the end of the plan |
| `request_follow_up` | `{ currentQuestion: number }` | Selects an evidence-linked follow-up with bounded deterministic templates |

The tools rely on the approved plan and at most the latest eligible final response to the current question. They have no access to resumes, recruiter-private data, or arbitrary operations. Topics proceed in order and normalized duplicate approved questions are removed. A follow-up may ask about FAISS only when the approved topic concerns retrieval and the answer mentions FAISS. Unclear answers can receive neutral clarification. A request to stop or repeat the question prevents automatic progression.

Progress verifies the current position and revision under a database lock. Replayed mutation IDs return the original result. Reusing one with changed arguments yields a conflict. Follow-ups are capped at one per topic and two per attempt, with checks for repeated questions. Voice tools use zero model dispatches. Hiring decisions, scoring, ranking, email, and second-round changes remain outside their scope.

## Refresh and finalization

The start and completion pages reload authorized state using the invitation cookie. The UI distinguishes active, interrupted, awaiting finalization, incomplete, failed, and completed attempts. Refresh restores application state without starting another call. The existing browser adapter preserves its microphone and connection error paths. Live audio reconnection remains unverified.

Callback intake stores the report and returns. Finalization runs as an explicit awaited action. A 60-second lease permits one current claimant. The existing offline observation graph receives the canonical turns. The application verifies exact candidate quotes and stable turn IDs. PostgreSQL checks those references again and enforces one report per attempt. Retryable drafting failures release the lease. A lost request can be retried after lease expiry.

## Run locally

Apply the versioned migrations to a disposable loopback Supabase instance. The native test harness also checks the migrations against temporary local PostgreSQL with a private Unix socket.

```sh
npm test
bash tests/postgres/run.sh
npm run lint
NEXT_TELEMETRY_DISABLED=1 npm run build
```

Set `VOICE_PHASE5_LOCAL=true`, `NEXT_PUBLIC_PHASE1A_OFFLINE=false`, and the isolated Supabase public URL and key in the local development process. Use `http://127.0.0.1:<port>` for the gateway and bind Next.js to `127.0.0.1`. Generate separate random 64-character lowercase hexadecimal tokens. Supply them as server variables `VOICE_PHASE5_WORKER_TOKEN` and `VOICE_PHASE5_PROVIDER_TOKEN`. In an administrative `psql` session connected to the disposable database, provision only the worker token digest. This example reads the token from the shell environment.

```sql
\getenv voice_worker_token VOICE_PHASE5_WORKER_TOKEN
insert into recruiter_private.voice_worker(token_hash)
values (sha256(convert_to(:'voice_worker_token', 'UTF8')))
on conflict (singleton) do update set token_hash = excluded.token_hash;
\unset voice_worker_token
```

Publish a synthetic interview through the recruiter API and issue an invitation. In Chrome, redeem it, consent, start the simulator, and simulate an answer. Refresh after a follow-up appears, advance the topic, and end the interview. The owned recruiter report should contain one draft with a candidate-turn citation. Use **Interrupt simulated call** to verify the interruption path.

For the automated replay, use the same local configuration, set `NODE_ENV=development`, and point `PHASE1B_APP_URL`, `PHASE1B_SUPABASE_URL`, and `PHASE1B_SUPABASE_ANON_KEY` at the running isolated app and stack.

```sh
node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON tests/phase5-http.mjs
```

## Verification and comparison

The replay covers four frozen scenarios involving testing, retrieval, a missing transcript, and interruption. The two completed scenarios expect five approved topics and four follow-ups. The previous browser mock plays its fixed conversation. Phase 5 exercises the local database, callback parser, tool executor, and observation graph with synthetic providers.

| Metric | Previous workflow | Phase 5 pilot |
| --- | ---: | ---: |
| Report-complete fixture runs | 2/4 | 2/4 |
| Duplicate completions or published reports | 0 | 0 |
| Preserved conversation turns | 4 | 14 |
| Approved topics covered | 1/5 | 5/5 |
| Follow-ups matching authored expectations | 0/4 | 4/4 |
| Duplicate question emissions | 0/2 | 0/9 |
| Verified durable re-entries | 0 | 6 |
| Observation model dispatches | 2 | 2 |

The Phase 5 replay recorded 19 successful tool responses and 16 expected bounded outcomes. Across 47 loopback callback requests, the final run measured 11.53 ms p50 and 40.17 ms p95. The previous in-memory mock took 1.42–1.78 ms from starting the mock call to a terminal callback. It had no HTTP/database step. The timings measure different local execution paths. Hosted tool selection, voice latency, speech recognition, and synthesis quality remain unmeasured.

## Live prerequisites and Phase 6

Before live use, verify a saved Vapi configuration and its authenticated callback delivery, trusted server-side call-to-attempt binding, artifact provenance, event ordering and loss behavior, and operational retention. Measure timing with the actual voice and transcription providers. Live feedback, email, CV downloads, and second-round mutations remain disabled.

Phase 6 can attach a LangGraph checkpointer to a separately authorized attempt identity. PostgreSQL remains the authority for application status, consent, transcript provenance, and publication. Verify tenant isolation, replay semantics, checkpoint deletion, and retention with synthetic data before adding persistent agent memory.
