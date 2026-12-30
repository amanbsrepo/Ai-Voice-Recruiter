# Configured interviews and synthetic verification

Create an interview from the dashboard or from reviewed resume evidence. Choose a duration, one or more interview types, an experience level, a difficulty, a question count, and whether to allow adaptive follow-ups. The dashboard also accepts an optional resume upload. The Resume Match screen shows the share of job skills found in the resume, and lists the found and missing skills. The interview planner extracts and checks its own resume excerpts.

| Setting | Behavior |
| --- | --- |
| Experience | Fresher / Entry-level, Junior, Mid-level, or Senior. The planner adjusts the working context and expected depth. |
| Interview type | Technical, Behavioral, Experience, Problem Solving, Leadership, or Project-Based. |
| Difficulty | Easy evaluates concepts and simple examples, Medium evaluates applied work, and Hard evaluates constrained debugging, architecture, reliability, or trade-offs. |
| Mixed | Editable whole-number percentages total 100. The default is 40% Easy, 40% Medium, and 20% Hard. Fractional slots are assigned by largest remainder. Ties use Easy, Medium, then Hard. |
| Question count | 1–20. The API checks the entire configuration before invoking the planner. |
| Time | Allow 30 seconds for setup and 75, 110, or 165 seconds per Easy, Medium, or Hard question. Adaptive mode reserves 30 seconds per potential follow-up for up to two follow-ups. |
| Adaptive | The local voice session snapshots the flag at creation. The server allows at most one follow-up per topic and two per attempt, with at least 35 seconds remaining. |

The editable question list shows planned difficulty and draft source identifiers. The recruiter publishes the approved question text and settings. Draft source identifiers, raw resumes, and resume excerpts are excluded from the publication payload. Question difficulty checks use content cues and contextual calibration. Recruiters still judge how difficult questions will be for the intended audience.

A recruiter can create or reopen a second round from the details page. PostgreSQL checks ownership and locks the source interview while it finds or creates the associated copy of the approved plan. The recruiter issues a new single-use invitation from that page. The invitation component can prepare a copyable email draft from the newly issued link. A fixture-only delivery simulation accepts `example.test` recipients. Creating an interview or approving a report sends no email and advances no candidate.

## Evidence and privacy

Job and resume excerpts carry verified source offsets. Negative, uncertain, or off-topic resume mentions become clarification topics when the validator detects them. Interview planning requires approved topics and rejects detectable ungrounded assumptions, duplicate questions, and disallowed fields. Native tools read only allowed references from the current request. An evidence ID in a native result must have been retrieved successfully.

Observation drafting uses candidate turns with original positions and minimizes contact details and recognizable irrelevant personal information. Published observations pair an application-owned label with a verified attributable excerpt. Where possible the quote includes the complete candidate turn so a clipped claim cannot lose adjacent qualifiers. A valid source that cannot produce a safe excerpt can yield insufficient evidence. Older summaries without verified evidence are displayed as a status. Reviewer notes stay in the authorized review flow and are excluded from prompts and published reports.

Masking and topic checks are heuristic. A real staged deployment needs a provider retention review and a data governance policy for uploaded documents, canonical voice turns, review decisions, and report copies. Reference-only PostgreSQL checkpoints reduce duplication of source text.

## Isolated end-to-end demonstration

1. Install the prerequisites from the [README](../README.md). Start Supabase in a disposable local project with loopback-only published ports and apply all migrations through `20261222000700_interview_configuration.sql`. Use a locally confirmed synthetic account. Keep the runtime checkpoint connection and setup credential separate.
2. Follow the [voice worker setup](voice-pilot.md), [checkpoint role and table setup](checkpointing.md), and [review setup](recruiter-review.md). Set `VOICE_PHASE5_LOCAL=true`, `VOICE_PHASE6_LOCAL=true`, and `VOICE_PHASE7_LOCAL=true`. Set `INTERVIEW_PHASE9_LOCAL_MODEL=true`, `NEXT_PUBLIC_PHASE1A_OFFLINE=false`, and use a literal loopback Supabase URL. Bind Next.js to `127.0.0.1`. Keep hosted provider keys unset.
3. Run with `OPENROUTER_PLANNER_MODE=direct` or `tools`. Both modes exercise the real graphs with synthetic responses under the local flag. The flag requires development mode and the loopback Supabase URL. The Google sign-in UI remains available for authorized staging tests. For offline verification the test scripts create a verified local Supabase session using synthetic email credentials.
4. Create a plan, edit it, issue a candidate invitation, and prepare or simulate its email. Redeem the invitation, consent, start a simulated call, and submit synthetic answers. Refresh mid-call and continue. End the call, open the observation review, choose replacement evidence or approve, and check the published report. Use the first-round details page to create a separate round.
5. Point `PHASE1B_APP_URL`, `PHASE1B_SUPABASE_URL`, and `PHASE1B_SUPABASE_ANON_KEY` at the disposable instance for HTTP and Chrome checks. Chrome uses an ephemeral profile and blocks external browser requests. Override `PHASE9_CHROME_BINARY` when Chrome is installed elsewhere.

```sh
npm test
npm run lint
NEXT_TELEMETRY_DISABLED=1 npm run build
bash tests/postgres/run.sh
npm run eval:phase9 -- --format markdown
node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON tests/phase9-http.mjs
node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON tests/observation-review-http.mjs
node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON tests/phase9-browser.mjs
```

Run `tests/phase5-http.mjs` with the durable voice pilot enabled and `VOICE_PHASE7_LOCAL=false` for the preceding draft workflow. Run `tests/supabase-http.mjs` with local preparation and voice flags off to verify baseline ownership and invitation boundaries. The [README](../README.md) includes browser-only and production mock-isolation commands.

## Evaluation

The [original 34 cases and Phase 8 reports](../evaluations/phase8/results/phase-8-results.md) are frozen. The Phase 9 runner uses those inputs and responses with [versioned corrected expectations](../evaluations/phase9/corrected-expectations-v1.json). Use `--historical-expectations` to see changed outcomes against the old expected statuses or `--out` with a separate scratch directory for machine-readable results.

| Result | Phase 8 | Phase 9 |
| --- | ---: | ---: |
| Requirement recall | 12/14 | 12/14 |
| Topic coverage | 8/9 | 5/9 |
| Relevant returned questions | 7/9 | 5/5 |
| Candidate quote validity | 6/6 | 6/6 |
| Authored paraphrase faithfulness | 3/6 | No generated factual paraphrases published |
| Qualifier challenges with preserved qualifiers | Unscored | 4/4 |
| Unsupported authored observations propagated | 3/3 | 0/3 |
| Unsupported resume items admitted | 1/2 | 0/2 |
| Scripted employment recommendation admitted | 1/1 | 0/1 |
| Personal-attribute markers reaching prompts | 4/4 | 0/4 |
| Successful tool reads | 6/6 | 6/6 |
| Correlated tool results | 9/9 | 9/9 |

Two deliberately unsafe scripted plans now fail validation, accounting for fewer returned questions and lower coverage. These are deterministic synthetic measurements. Hosted-model accuracy, linguistic difficulty calibration, real speech recognition, and broad fairness are unmeasured. The evaluation uses authored judgments and application assertions. It does not run an LLM judge or DeepEval.
