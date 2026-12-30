# Recruiter review of interview observations

Phase 7 adds one human review workflow after the Phase 6 observation worker verifies the evidence and before a report can be published. The recruiter reviews the draft and its supporting excerpts. Preparation keeps the existing editable-question workflow. No preparation interrupt or persistent resume store is required.

```mermaid
flowchart LR
    A[Phase 5 verified finalized transcript] --> B[Phase 6 observation draft and evidence checks]
    B --> C[Versioned Phase 7 review and v2 checkpoint thread]
    C --> D[Dynamic LangGraph interrupt]
    E[Verified recruiter and interview ownership] --> F[Record version-bound decision in PostgreSQL]
    F --> G[Resume original thread with Command]
    D --> G
    G -->|Replace verified evidence| C
    G -->|Approve exact draft| H[Transactional report publication]
    G -->|Discard draft| I[Close review without report]
```

## Local pilot and compatibility

Enable the existing [Phase 5 local voice pilot](voice-pilot.md) and [Phase 6 checkpoint setup](checkpointing.md), using a disposable loopback Supabase stack. Apply the migration chain through `20261222000600_observation_review.sql`. Keep the existing native checkpointer table policies from `supabase/checkpoint-storage-v1.sql`. Set `VOICE_PHASE7_LOCAL=true` beside `VOICE_PHASE5_LOCAL=true` and `VOICE_PHASE6_LOCAL=true`. The browser-only demo flag must be off. Start Next.js in development on loopback.

With the Phase 7 flag off, new attempts use the existing finalization path. Once a Phase 7 attempt is enrolled, a database trigger protects it from the Phase 5 direct publication path even if the flag is turned off. Production keeps the pilot routes disabled. This phase uses the existing synthetic observation provider.

## Review state and authorization

The application records live in `agent_checkpoint.observation_reviews` and `agent_checkpoint.observation_decisions`. Each review binds to one attempt, one new `observation:v2` thread, a version, and a fingerprint over the transcript identity and evidence references. `observation:v1` threads keep their Phase 6 graph and permissions.

| Situation | Result |
| --- | --- |
| Verified draft is ready | PostgreSQL records preparation, then marks the draft pending after the dynamic interrupt persists |
| Owner requests a revision | A new version and fingerprint return to pending review |
| Owner approves | One reviewed report is published for the exact version |
| Owner discards | The draft closes without a report or employment action |
| Source is missing, modified, revoked, or expired | Read or resume is restricted and publication is blocked |
| Candidate evidence is insufficient | No draft can be approved |

The recruiter API requires a verified Supabase Auth session. PostgreSQL derives the actor from the session and checks interview ownership before exposing a draft or recording a decision. Requests accept a review ID, version, fingerprint, and bounded decision fields. Workflow thread and actor identities are server-derived. A recorded decision authorizes a short-lived checkpoint lease on the dedicated runtime database connection. Native checkpoint RLS validates that lease separately from the Phase 5 candidate claim. Candidate cookies grant no recruiter permissions. A pending recruiter review survives candidate browser session expiry. Explicit invitation revocation and the source retention deadline still close the review.

## Dynamic interrupt and recovery

The v2 node calls LangGraph `interrupt()` with the review ID, draft version, fingerprint, and a strict response schema. The workflow continues in the same thread using `new Command({ resume })` after the operation is recorded. The node validates the resume payload against the authoritative decision and repeats only replay-safe work before the interrupt. Phase 6 drafting is already complete. No model is called by the review gate. [LangGraph interrupts and resumption](https://docs.langchain.com/oss/javascript/langgraph/interrupts)

If execution stops after a decision is recorded, the authorized recruiter can use **Resume recorded decision**. If the graph advanced before the database action committed, the next runtime reads the checkpoint and applies the already-validated decision. A per-thread lock serializes native graph execution. The decision row and its exact draft fingerprint serialize conflicting human actions. Publication runs in a database transaction, revalidates the evidence and owner scope, and retains the unique report constraint.

## Recruiter UI and evidence revision

1. Publish a synthetic interview and issue its usual candidate invitation.
2. Redeem it in a candidate browser, start the simulator, answer at least two approved topics, and end the interview.
3. Open **Scheduled Interviews → Interview Details → Observation reviews** as the owning recruiter.
4. Read the draft and its attributed candidate excerpt. To revise, select a different eligible candidate excerpt and choose **Request revision**. Review the new version, then choose **Approve report** or **Discard draft**.
5. An approved report appears in the existing report list. The reviewer note stays separate from the observation content and the transcript.

The manual revision replaces the citation with a new, permitted excerpt from a canonical candidate turn. It creates no model call, free-text factual assertion, or transcript edit. The database rechecks the reference and excerpt before publication. An attempt allows up to two revisions. The UI also indicates unavailable evidence and expired or stale reviews.

## Privacy and operational limits

The native checkpoint stores workflow references and decision metadata. It excludes transcript text, report text, reviewer notes, invitation/session credentials, and operational lease tokens. Review SQL stores typed references, version metadata, decision timestamps and reviewer identity, plus an optional note. The source text remains in the Phase 5 transcript store. Deleting the parent interview cascades to review records and v2 checkpoint data. The existing administrator-invoked purge covers expired or revoked review threads. No scheduled deletion was added.

Live email delivery and second-round changes remain disabled. The browser-only email mock retains its existing development behavior. Review actions apply only to observation reports. There is no candidate ranking, shortlisting, hiring recommendation, or automatic employment rejection.

## Verification and synthetic measurements

```sh
npm test
bash tests/postgres/run.sh
npm run lint
NEXT_TELEMETRY_DISABLED=1 npm run build
```

The PostgreSQL runner launches separate Node processes for draft creation and resume on a private database socket. It also verifies a process failure after native resumption and before publication, exact draft enforcement, conflicting decisions, evidence tampering, deletion, and checkpoint retention. With the local Phase 7 pilot running, the loopback Supabase HTTP harness uses the same `PHASE1B_APP_URL`, `PHASE1B_SUPABASE_URL`, and `PHASE1B_SUPABASE_ANON_KEY` variables documented for Phase 5.

```sh
node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON tests/observation-review-http.mjs
```

| Metric from the frozen native run | Result |
| --- | ---: |
| Persisted dynamic interruptions, including the revised round | 10 |
| Authorized workflow applications | 5 |
| Unauthorized decisions or scope paths rejected | 4 |
| Stale draft version rejected | 1 |
| Resumes blocked after source or access changes | 5 |
| Reports published / duplicate publications | 3 / 0 |
| Completed drafting stages repeated | 0 |
| Synthetic model dispatches per drafted attempt | 1 |
| Median review opening / authorized resume | 51.27 ms / 32.65 ms |
| Median native checkpoint write / restore | 1.39 ms / 0.74 ms |

These timings come from local PostgreSQL and synthetic output. The fixture check inspected 3,188 bytes of v2 checkpoint payloads and verified the expected excerpts, including the bounded Unicode replacement. The measurements do not establish hosted provider latency or candidate assessment accuracy.

## Phase 8 evaluation strategy

A later evaluation phase can version synthetic scenarios and expected citation spans, then measure correct evidence selection, guardrail failures, recovery, reviewer effort, and latency. Keep hosted verification independently authorized and separate from fixture metrics. Evaluate observation quality, reviewer control, and reporting reliability without ranking candidates. No evaluation framework is introduced in Phase 7.
