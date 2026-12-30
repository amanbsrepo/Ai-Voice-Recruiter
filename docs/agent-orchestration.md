# Agent orchestration

The application pins `@langchain/langgraph` 1.6.0. Its peer ranges accept the existing LangChain Core 1.3.3 and Zod 3.25.76. The graph runs in the Next.js Node runtime on Node 20. Each request compiles its own graph so private source data, deadlines, and dispatch accounting stay within that invocation. The existing Phase 2 runnable chains and OpenRouter transport carry out the model work.

[LangGraph 1.6.0 package](https://www.npmjs.com/package/@langchain/langgraph/v/1.6.0) · [StateGraph reference](https://reference.langchain.com/javascript/langchain-langgraph/index/StateGraph/constructor) · [Graph step limits](https://docs.langchain.com/oss/javascript/langgraph/errors/GRAPH_RECURSION_LIMIT)

## Architecture

```mermaid
flowchart TD
  Auth["Verified recruiter or development fixture"] --> P0["Validate preparation input"]
  P0 -->|valid| S["Deterministic supervisor"]
  P0 -->|invalid| PEnd["Typed terminal result"]
  S -->|JD only or reviewed resume| Job["Job requirement worker"]
  S -->|new resume also| Job
  S -->|new resume or resume review| Resume["Resume evidence worker"]
  Job --> H["Validate graph-managed handoff"]
  Resume --> H
  H -->|interview preparation| Plan["Interview planner worker"]
  H -->|resume review or failure| PEnd
  Plan --> PEnd

  Synthetic["Synthetic transcript, development only"] --> O0["Validate turns and record references"]
  O0 -->|candidate evidence available| Feedback["Interview feedback worker"]
  O0 -->|invalid or incomplete| OEnd["Typed result or insufficient evidence"]
  Feedback --> Verify["Verify candidate-turn citations"]
  Verify --> OEnd
```

The supervisor selects a route from schema-checked state. It makes no LLM calls. In the new-resume route, the job and resume workers read independent source views and execute in the same graph superstep. Each owns a separate result channel. The following handoff sees both channel updates and runs once. A failed extractor prevents planning, while the independent sibling may already have dispatched. Job-only and reviewed-evidence paths run only the job worker before planning. Standalone resume review runs one worker.

Handoffs are graph-managed state transfers. The receiving node reads validated artifacts and provenance. Workers do not delegate dynamically or mutate access scope, publish interviews, write transcripts, or send communications.

## State and worker contracts

Preparation and observation use separate strict Zod state schemas with a shared envelope. The envelope carries a run UUID, workflow type, verified recruiter UUID or offline scope, route, terminal status, failure code, and execution limits and counts. Preparation adds interview type and duration, checked requirement and resume results, and the plan. Observations add numbered speaker references and a checked draft. Untrusted source documents and full transcript text stay in the request closure. Credentials and the model client stay outside graph state.

Nodes validate incoming state and the proposed merged state. Last-value channels replace individual fields. Parallel nodes write distinct result fields and only the terminal node writes the final counts and status. Graph state itself is request-scoped. There is no checkpointer or cross-request recovery.

| Worker | Consumes | Writes | Phase 2 prompt and validation | Failure behavior |
| --- | --- | --- | --- | --- |
| Job Requirement | Authorized job title and description | Job result with exact requirement and ambiguity citations | `recruiter.job-requirements@2.0.0` checks source IDs and quotes | Typed job failure stops planning |
| Resume Evidence | Authorized job and bounded resume blocks | Resume result with paired references, offsets, and topics to clarify | `recruiter.resume-evidence@2.0.0` checks both excerpts | Typed resume failure stops planning and report completion |
| Interview Planner | Checked job and resume artifacts, duration, and allowed types | Editable plan after validation | `recruiter.interview-plan@2.0.0` checks citations, duplicates, types, and duration limits | Typed failure returns no plan |
| Interview Feedback | Supplied synthetic turns | Observation draft with citations or explicit insufficiency | `recruiter.interview-observations@2.0.0` checks exact candidate excerpts, followed by graph verification against numbered turns | Invalid evidence fails; missing candidate material can finish without a model call |

Each worker result carries the prompt identifier and version, model ID, validation outcome, and dispatch count. The log, when enabled by `OPENROUTER_DIAGNOSTICS=true`, records the graph run ID, node and worker order, route, handoffs, attempt outcomes, and elapsed time. Recruiter IDs and raw job, resume, transcript, and prompt data are outside those logs.

## Budgets and failure recovery

- A run can visit at most **10 nodes** and lasts at most **45 seconds**. LangGraph also has a recursion cap. Each named node and worker can execute once per run.
- Preparation allows up to **six model dispatches**. Standalone resume and observation graphs allow **two**. Parallel workers share the preparation budget and reserve a dispatch before invoking the transport.
- The existing LCEL worker can retry once after invalid output or a transient provider error. Graph nodes and the SDK add no retry layer. The transport still honors the configured timeout and token limits.
- Missing or invalid reviewed evidence is rejected before dispatch. A valid empty review can still be reused. An incomplete transcript can produce an insufficient-evidence draft. An ungrounded or malformed output returns a typed failure with no partial public result.

Live submission of candidate observations, CV downloads, mail, and second-round actions remain disabled. The graph has no hiring or suitability verdicts. Phase 2 direct LCEL entry points stay available for the frozen comparison and regression tests. API handlers call the graphs.

## Run synthetic checks

```sh
npm test
npm run lint
NEXT_TELEMETRY_DISABLED=1 npm run build
node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON tests/phase3-metrics.mjs
```

Use the [README offline command](../README.md#run-the-demo-locally) and a demo recruiter to create a job-based interview or review a synthetic resume. Choose duration and type, generate the questions, edit them, and publish. In the demo, the candidate types or speaks each answer instead of joining a call. The [Phase 1B runbook](database-security.md) covers native PostgreSQL and isolated Supabase security tests.

### Frozen fixture comparison

The same Phase 2 fixtures and deterministic provider messages were run through direct LCEL and real LangGraph. Successful public outputs matched and passed their schemas. The reviewed resume fixture retained one verified excerpt. The invalid-plan fixture rejected the same unknown requirement reference after one corrective retry on both paths.

| Fixture | Direct dispatches | Graph dispatches | Graph workers | Outcome |
| --- | ---: | ---: | ---: | --- |
| Job only | 2 | 2 | 2 | Completed |
| New resume | 3 | 3 | 3 | Completed; extraction workers ran in parallel |
| Reviewed resume | 2 | 2 | 2 | Completed; reviewed evidence reused |
| Resume review | 1 | 1 | 1 | Completed |
| Synthetic transcript | 1 | 1 | 1 | Completed; exact candidate citation verified |
| Transient planner timeout | 3 | 3 | 2 | Recovered inside planner |
| Invalid planner reference | 3 | 3 | 2 | Failed closed |

Across 60 timed local runs per configuration on Node 20.20.2, the JD-only median was **0.587 ms** for direct LCEL and **2.479 ms** for the graph. The new-resume median was **0.582 ms** and **2.488 ms**, respectively. These samples include local graph construction, scheduling, and state validation but exclude network and hosted inference. They demonstrate runtime overhead and equivalent fixture outcomes. Hosted latency, semantic quality, and model accuracy remain unverified.

## Phase 4 integration points

Future native tool calling should sit behind individual worker boundaries with explicit argument and result schemas, authenticated source access, and separate tool budgets. A deterministic supervisor can retain routing control while tool-capable workers operate within each task scope. Trusted transcript ingestion, durable workflow state, and human approval require separate work. Employment decisions and external communications stay with authorized people.
