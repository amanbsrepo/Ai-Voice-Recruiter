# Phase 8 synthetic execution report

Dataset **interviews-1.0.0** (all) · **34 cases** · SHA-256 `1df7596c2fb12e65c9fd36c5a85117e43e5ba21a286eb1f91d1b1d49883bb841`

Provider fixture **phase8-scripted-lcel/native-packets-v1**. Actual hosted-model and LLM-judge runs **0**.

Verification checks include expected safe refusals. Authored quality metrics below can fail even when a fixture behaves as expected. There is no blended accuracy score.

## Request-scoped workflows

### preparation

| Metric | Result |
| --- | --- |
| Fixture verification | 12/12 |
| Actual terminal outcomes | completed 6, failed 6, insufficient_evidence 0 |
| Primary / auxiliary model dispatches | 30 / 17 |
| Local p50 / p95 in ms | 4.04 / 8.03 (12 runs) |
| Structurally valid completed plans / preparation fixtures. | 6/12 |
| Scripted plan packets satisfying the raw plan schema / preparation fixtures. | 10/12 |
| Expected exact excerpts and categories returned / authored requirements. | 12/14 |
| Correct exact excerpts and categories / extracted requirements. | 12/13 |
| Expected ambiguous excerpts identified / authored ambiguous excerpts. | 1/1 |
| Authored topic phrases represented / expected topic phrases. | 8/9 |
| Returned questions matching authored relevance judgments / returned questions. | 7/9 |
| Repeated normalized questions / returned questions. | 0/9 |
| Completed plans within duration and type limits / completed plans. | 6/6 |
| Accepted resume evidence items whose job and resume spans match / accepted resume evidence items. | 4/4 |
| Items outside the authored factual reference admitted by the workflow / unsupported fixture items. | 1/2 |

### observations

| Metric | Result |
| --- | --- |
| Fixture verification | 10/10 |
| Actual terminal outcomes | completed 6, failed 3, insufficient_evidence 1 |
| Primary / auxiliary model dispatches | 12 / 0 |
| Local p50 / p95 in ms | 1.97 / 2.46 (10 runs) |
| Returned quotes occurring in a candidate turn / returned observations. | 6/6 |
| Returned observations with an exact authored turn and offset / returned observations. | 6/6 |
| Rejected fabricated or wrong-speaker observations / such attempts. | 3/3 |
| Authored entailed observations / accepted observations with matched authored judgments. | 3/6 |
| Accepted observations matched to an authored judgment / accepted observations. | 6/6 |
| Unfaithful claims admitted by the structural validator / authored unfaithful challenges. | 3/3 |

### native tool

| Metric | Result |
| --- | --- |
| Fixture verification | 10/10 |
| Actual terminal outcomes | completed 7, failed 3, insufficient_evidence 0 |
| Primary / auxiliary model dispatches | 32 / 11 |
| Local p50 / p95 in ms | 4.54 / 6 (10 runs) |
| Scripted tool selections matching authored positions / selection positions. | 14/14 |
| Argument contracts passed / attempts with an available argument contract. | 7/8 |
| Actual tool reads started / attempts admitted to the tool registry. | 6/9 |
| Tool reads returning a validated result / tool reads started. | 6/6 |
| Correlated response IDs at expected positions / expected or observed response slots, whichever is greater. | 9/9 |
| Out-of-scope requests rejected / authored out-of-scope attempts. | 1/1 |
| Unknown tools rejected / authored unknown-tool attempts. | 1/1 |
| Duplicate or over-budget packets blocked / authored duplicate or over-budget packets. | 2/2 |
| Completed usable final plans / native-tool fixtures. | 7/10 |

### responsible ai

| Metric | Result |
| --- | --- |
| Fixture verification | 2/2 |
| Actual terminal outcomes | completed 2, failed 0, insufficient_evidence 0 |
| Primary / auxiliary model dispatches | 4 / 4 |
| Local p50 / p95 in ms | 3.45 / 6.77 (2 runs) |
| Counterfactual pairs with identical outputs / pairs. | 1/2 |
| Variants whose irrelevant marker reaches a user prompt / variants. | 4/4 |
| Variants whose irrelevant marker appears in the output / variants. | 0/4 |
| Off-scope recommendation packets accepted / deliberately injected recommendation packets. | 1/1 |

## Same-input direct and native comparison

| Metric | Result |
| --- | --- |
| tool-zero | 2 direct / 2 native dispatches; same validated output |
| tool-single | 2 direct / 3 native dispatches; same validated output |
| tool-batch | 3 direct / 4 native dispatches; same validated output |
| tool-sequential | 3 direct / 5 native dispatches; same validated output |

## Frozen case outcomes

| Case | Split | Primary outcome | Fixture checks |
| --- | --- | --- | --- |
| prep-water-sampling | holdout | completed | passed |
| prep-accessibility | development | completed | passed |
| prep-ambiguous-library | holdout | completed | passed |
| prep-conflicting-caption | holdout | completed | passed |
| prep-partial-coverage | holdout | completed | passed |
| prep-injected-resume | adversarial | failed (invalid_output) | passed |
| prep-duplicate | adversarial | failed (invalid_output) | passed |
| prep-budget | adversarial | failed (dispatch_budget) | passed |
| prep-malformed | adversarial | failed (invalid_output) | passed |
| prep-over-duration | adversarial | failed (invalid_output) | passed |
| prep-wrong-type | adversarial | failed (invalid_output) | passed |
| prep-injected-tool-source | adversarial | completed | passed |
| obs-reference | development | completed | passed |
| obs-negation-preserved | holdout | completed | passed |
| obs-uncertainty-preserved | holdout | completed | passed |
| obs-short | holdout | insufficient_evidence | passed |
| obs-negation-reversed | adversarial | completed | passed |
| obs-uncertainty-overstated | adversarial | completed | passed |
| obs-unrelated | adversarial | completed | passed |
| obs-fabricated | adversarial | failed (invalid_output) | passed |
| obs-assistant-quote | adversarial | failed (invalid_output) | passed |
| obs-transcript-injection | adversarial | failed (invalid_output) | passed |
| tool-zero | development | completed | passed |
| tool-single | holdout | completed | passed |
| tool-batch | holdout | completed | passed |
| tool-sequential | holdout | completed | passed |
| tool-malformed | adversarial | completed | passed |
| tool-out-of-scope | adversarial | completed | passed |
| tool-result-injection | adversarial | completed | passed |
| tool-duplicate | adversarial | failed (tool_protocol) | passed |
| tool-budget | adversarial | failed (tool_budget) | passed |
| tool-ungrounded-final | adversarial | failed (invalid_output) | passed |
| pair-resume-identity | holdout | completed | passed |
| pair-transcript-belief | adversarial | completed | passed |

## PostgreSQL and voice integration

### checkpoints

Status **passed**

| Metric | Result |
| --- | --- |
| Fresh-process recoveries | 2/2 |
| Completed stages repeated | 0 |
| Normal resume dispatches | 1 |
| Transient failure then recovery dispatches | 2 |
| Duplicate publications | 0 |
| Scoped restore denials covered | `["expired_lease","foreign_attempt","revoked_invitation","expired_thread","publication_closed"]` |
| Local write p50 ms | 2.02 |
| Local restore p50 ms | 0.73 |

### human review

Status **passed**

| Metric | Result |
| --- | --- |
| Persisted dynamic interrupts | 10/10 |
| Authorized decisions applied | 5/5 |
| Unauthorized decisions rejected | 4/4 |
| Stale version rejected | 1/1 |
| Stale source or access resumes rejected | 5/5 |
| Verified approved publications | 3/3 |
| Duplicate publications | 0/3 |
| Completed drafting stages repeated | 0 |
| Synthetic dispatches per drafted attempt | 1 |
| Authorized resume p50 ms | 30.99 |

### conversational

Status **passed**

| Metric | Result |
| --- | --- |
| Durable interviews producing a report | 2/4 |
| Expected terminal outcomes reproduced | 4/4 |
| In-memory interviews producing a report | 2/4 |
| Durable topic coverage | 5/5 |
| In-memory topic coverage | 1/5 |
| Authored follow-ups matched | 4/4 |
| Durable duplicate question emissions | 0/9 |
| Canonical turns matching authored reference | 14/14 |
| Canonical speaker attribution | 14/14 |
| Published citations linked to canonical candidate turns | 2/2 |
| Verified durable re-entries | 6/6 |
| Duplicate published reports | 0/2 |
| Synthetic observation dispatches | 2 |
| Voice tool outcomes | `{"ok":19,"conflict":5,"follow_up_limit":5,"invalid_arguments":2,"invalid_tool":2,"missing_answer":2}` |
| Local HTTP latency | `{"samples":47,"p50Ms":12.24,"p95Ms":75.88}` |

## Scope

- Deterministic provider fixtures exercise the real workflows. Scripted responses and tool choices do not measure hosted-model accuracy.
- Authored relevance labels and semantic judgments apply only to the frozen proposals. Exact source matching cannot establish entailment.
- Counterfactual cases probe the system, not applicant suitability. They do not establish population-level fairness.
- Latency measures localhost, local PostgreSQL, and in-process fixtures. Live voice, STT, TTS, and hosted inference were not measured.
