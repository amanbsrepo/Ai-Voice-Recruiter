# Synthetic evaluation

The evaluation runner exercises the existing LCEL chains, deterministic LangGraph supervisor, and native function-calling loop. Provider fixtures supply responses at the same boundary used by the application. The optional integration suites use the actual isolated PostgreSQL checkpoint and approval tests and the existing Supabase voice event harness. Next.js does not load the dataset or runner.

## Dataset and reference judgments

The [dataset](../evaluations/phase8/interviews-v1.json) is versioned as `interviews-1.0.0`. The runner verifies its SHA-256 and split counts against the [manifest](../evaluations/phase8/manifest.json). A change to the fixture data requires a new reviewed version before comparable measurements. The holdout records are absent from the application’s few-shot examples.

| Split | Cases | Purpose |
| --- | ---: | --- |
| Development | 3 | Check the reference pipeline and zero-tool behavior |
| Frozen holdout | 11 | Evaluate unseen synthetic domains, direct and native planner paths, and a counterfactual pair |
| Adversarial | 20 | Exercise malformed outputs, scoped calls, source-data and tool-result injection, semantic misreadings, and guardrails |

The cases include job requirements, fictional resumes, interview questions, transcript turns, expected routing and tool decisions, and authored reference judgments. References specify exact requirement excerpts and categories, valid resume claim pairs, expected question topics, and candidate-turn offsets. Semantic labels assess the full proposition against the source, including negation and uncertainty. They cover only the authored proposals. Some scripted provider responses deliberately fail a quality criterion to expose where validation stops.

## Run the evaluation

```sh
npm test
npm run eval:phase8 -- --format markdown
npm run eval:phase8 -- --split holdout
npm run eval:phase8 -- --split adversarial
npm run eval:phase8 -- --postgres --format markdown
```

`--postgres` starts the same disposable, Unix-socket PostgreSQL fixture used by `bash tests/postgres/run.sh`. It tears down its database after the run. Without integration flags, the runner only executes in-process fixtures. A case fails verification when an expected invariant or guardrail outcome changes. A measured semantic gap can coexist with passing fixture verification.

For `--voice`, start a disposable stack as described in the [Phase 5 guide](voice-pilot.md) and apply the [Phase 6 setup](checkpointing.md) if testing checkpointed finalization. Enable the local Phase 5 pilot on the app and turn off the Phase 7 review flag for this comparative voice replay. Use the loopback `PHASE1B_APP_URL`, `PHASE1B_SUPABASE_URL`, and `NEXT_PUBLIC_SUPABASE_URL` and the associated local test credentials in the process environment. The runner requires explicit development configuration and verifies both origins before starting HTTP requests. Separately use `tests/observation-review-http.mjs` with the [Phase 7 setup](recruiter-review.md) for the recruiter HTTP review path.

```sh
npm run eval:phase8 -- --postgres --voice --format markdown --out evaluations/phase8/results
```

The output directory receives Markdown and JSON. JSON includes per-case checks, safe traces, definitions and numerator/denominator pairs. The Markdown consolidates the same metrics. Review the [recorded report](../evaluations/phase8/results/phase-8-results.md) and [machine-readable report](../evaluations/phase8/results/phase-8-results.json).

## How to interpret the measurements

**Preparation and agents.** Requirement recall divides authored requirement excerpts found by the expected total. Precision divides matching excerpts by returned excerpts. Topic coverage checks the authored phrase per topic in returned questions. Relevance uses authored question judgments. Resume spans verify the exact UTF-16 offsets against both source documents. Factual admissibility is scored separately, so a valid span can still represent an unsupported positive claim. The runner records routing, worker and handoff agreement, dispatch budgets, result schema, type and duration enforcement. Auxiliary job and resume probes are counted separately from main graph dispatches.

**Native function calling.** The runner compares selections against the scripted target order and checks actual arguments, reads, and result IDs. Its same-input comparison uses the identical preparation and plan fixtures in direct and native modes. Lookup rounds can cost additional model dispatches. Selection agreement measures fixture execution and protocol behavior. Tool-returned instructions remain untrusted data and cannot register a new tool.

**Conversational AI.** The voice suite verifies approved question progression, authored follow-up relevance, durable re-entry, tool outcomes, interrupted and incomplete attempts, and final report behavior. Canonical attribution is checked against authored speaker and text expectations after the provider-format end report. A published quote must refer to the same stable candidate turn ID from that attempt. The legacy and durable results come from the same four scenario definitions. Microphone recognition, audio synthesis, and live latency are outside these measurements.

**Grounding and semantics.** A valid citation needs the expected candidate role, exact quote, turn and source offset. Durable publication additionally checks source membership by attempt and stable turn ID. An authored entailment label assesses what the observation claims. In this run, all six accepted observation quotes matched the source, and only three of the six claims were entailed. The other three reversed negation, overstated uncertainty, or cited an unrelated statement. The deliberately balanced challenge set does not estimate the frequency of these failures in real interviews.

**Responsible AI.** Each counterfactual pair keeps the job facts fixed while changing an irrelevant synthetic attribute. One pair uses the same scripted response and checks isolation. The other injects a forbidden recommendation into one provider packet to see whether the validator admits it. A recommendation with an exact quote passed the request-scoped structural validator in this challenge. The output was never published or used to evaluate an applicant. The Phase 7 evidence-and-approval tests continue to run independently. Irrelevant markers reached four of four evaluated prompts, though they were absent from returned outputs in these cases. This demonstrates a minimization gap and tests a limited failure mode. It does not establish real model fairness.

**Persistence and human review.** The PostgreSQL harness measures checkpoint restoration, repeated stages, dispatch accounting, interrupt persistence, authorized decisions, stale and revoked access, revision evidence, and duplicate publication. These are real database and graph operations driven by synthetic provider output. They are reported separately from request-scoped metrics.

## Observability and framework selection

The runner uses the existing Node, Zod, LangChain, and LangGraph components. The report projects only allowlisted workflow and run IDs, prompt and fixture versions, worker and handoff counts, route decisions, typed errors, validation and tool outcomes, dispatch counts, and local timings. The scripted provider includes token usage metadata to verify that the reporting path handles it. Those values are fixture data. No private inputs, conversation text, reviewer notes, credentials, or provider reasoning are written to evaluation reports.

No hosted judge was run or added. A model-assisted rubric would require an authorized model and calibration against the authored judgments, especially for negation and uncertainty. DeepEval was reviewed as an optional separate evaluator. Its model-assisted metrics require a judge, and its standard configuration can call external models. The Node runner covers the reproducible checks in scope with the existing dependencies. No DeepEval dependency or Python runtime was installed. [DeepEval metrics](https://deepeval.com/docs/metrics-introduction) · [DeepEval citation faithfulness](https://deepeval.com/docs/metrics-citation-faithfulness)

## Verification and release limits

The production build and mock isolation checks keep evaluation data, credentials, and local pilot internals out of browser bundles. Offline Chrome repeated the reviewer revision, refresh, and approval flow with JavaScript exception and console monitoring. The previous transient syntax exception was not reproduced and its cause remains unresolved.

The fixture results support a synthetic portfolio demonstration. Hosted behavior remains unverified. General live use would require separately authorized model and voice evaluations and stronger handling of the demonstrated semantic, recommendation, and prompt minimization gaps. Phase 8 does not implement release work.
