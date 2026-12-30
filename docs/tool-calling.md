# Native function calling

The authorized `POST /api/ai-model` flow validates the request and runs the existing interview preparation graph. The deterministic supervisor still selects the job-description-only, new-resume, or reviewed-resume path. Only the interview planner supports model-directed tool selection. The recruiter receives the existing editable question list and controls publication.

## Model and tool loop

```mermaid
flowchart LR
    A[Verified preparation handoff] --> B[Dispatch planner model]
    B -->|Native tool calls| C[Validate and execute allowlisted tools]
    C -->|Send correlated results| B
    B -->|Final JSON| D[Validate plan and citations]
    D -->|Valid| E[Return editable questions]
    D -->|Invalid with recovery available| B
    B -->|Eligible transient failure with recovery available| B
    B -->|Terminal failure| F[Return safe error]
    C -->|Timeout or cancellation| F
    D -->|Validation failure after recovery| F
```

The nested `StateGraph` runs a model node, a tool node, and a final validation node. The planner sends a short catalog of job excerpts, available evidence IDs, role and interview constraints. The model can finish directly or select relevant IDs through `tool_choice: "auto"`. The SDK sends native `tools` definitions and reads `choices[0].message.tool_calls`. Each accepted call batch is appended as an assistant tool-call message followed by one `role: "tool"` response per original `tool_call_id`. The final JSON still goes through the interview-plan contract. Intermediate assistant prose and provider reasoning fields are discarded. [OpenAI function calling](https://platform.openai.com/docs/guides/function-calling), [OpenRouter tool calling](https://openrouter.ai/docs/guides/features/tool-calling), [LangGraph StateGraph](https://reference.langchain.com/javascript/langchain-langgraph/index/StateGraph/constructor)

## Registry contracts

| Tool | Strict arguments | Successful result items | Availability |
| --- | --- | --- | --- |
| `get_job_requirements` | `{ids: [Q-ID, …]}` | `{id, category, quote}` with the verbatim verified job excerpt | Current request has checked requirements |
| `get_resume_evidence` | `{ids: [E-ID, …]}` | `{id, requirement, quote}` with the exact checked self-reported resume excerpt | Current request has checked resume evidence |

Each call accepts one to three distinct IDs. The server validates arguments and results with strict Zod contracts and matches returned items against the request’s verified records. The lookup maps are constructed exclusively from the authorized planner handoff and discarded after the request. Other agents and client callers have no tool executor, and the model has no recruiter, candidate, or interview identity parameters. The tools have no database, filesystem, shell, arbitrary network, or write access.

A synthetic model might emit `id: "call_job_1"` for `get_job_requirements` with the argument JSON `{"ids":["Q1"]}`. The correlated tool result is `{"ok":true,"items":[{"id":"Q1","category":"technical","quote":"Operate a queue monitoring service"}]}`. An ID absent from this request yields `{"ok":false,"error":{"code":"scope_denied"}}`. Unknown names, invalid arguments, execution failures, invalid returned data, and oversized results also yield safe codes. Duplicate IDs and malformed native packets fail the planner before their batch executes.

Job and resume text remains untrusted even after excerpt verification. The model receives it as user data or a tool result. Server-controlled allowlists and contracts enforce authority independently of the instructions. Final schema and source checks enforce approved question types, question counts, normalized duplicate detection, existing Q references, and E references retrieved successfully in this run. Clarification questions can cover ambiguity. A valid reference establishes where an excerpt came from. A recruiter still reviews whether each question faithfully uses that excerpt and avoids unsupported assumptions.

## Budgets and diagnostics

| Limit | Value |
| --- | --- |
| Preparation graph | 10 outer nodes, 6 shared model dispatches, 45 seconds total |
| Tool planner | 4 model dispatches, 2 tool rounds, 2 calls per response, 3 attempts including rejected calls, 10 nested graph recursion limit |
| Individual read | 250 ms with cancellation and a terminal timeout |
| Payloads | 2,048 UTF-8 bytes per argument string, 4,096 UTF-8 bytes per successful tool envelope, 48,000 UTF-8 bytes per serialized message history, 20,000 JS string code units for final JSON |
| Provider | SDK retries disabled, 8 seconds and 1,400 output tokens by default, configurable within the existing 1–10 second and 256–2,400 token bounds |

One planner recovery covers either an eligible transient dispatch failure or an invalid final response. The planner stays within its local and shared budgets during recovery. Capability failures, malformed envelopes, duplicate IDs, and deadline or budget exhaustion terminate without a plan. Phase 3 outer budgets and the two-dispatch limits for the other workers are unchanged.

`OPENROUTER_DIAGNOSTICS=true` enables bounded server-side metadata for the run, worker, allowlisted tool name, local call alias, latency, validation outcome, safe error category, dispatch count and remaining attempts. Provider correlation IDs are used for the in-flight protocol only. Tool arguments, excerpts, source documents, hidden reasoning, and provider error bodies are excluded from this metadata. Keep LangChain tracing disabled for recruiter workflows.

## Mode selection and provider support

Signed-in integrations default to the Phase 3 `direct` planner. Set server-side `OPENROUTER_PLANNER_MODE=tools` and `OPENROUTER_TOOL_MODEL` to opt in explicitly. `OPENROUTER_MODEL` still selects the direct transport model. Offline development defaults to native synthetic packets. Set `OPENROUTER_PLANNER_MODE=direct` to compare the existing behavior. Request bodies cannot choose a mode, model, or execution scope.

The native adapter requests OpenRouter routing with `provider.require_parameters=true` when it advertises tools, to select endpoints that accept the supplied parameters. An explicit unsupported-tools response becomes a safe capability error. The build and synthetic verification do not establish which hosted models support native calls or which provider routes handle every packet shape. Model and route validation with synthetic data requires a separately authorized hosted check. [OpenRouter provider routing](https://openrouter.ai/docs/guides/routing/provider-selection)

## Synthetic verification

```sh
npm test
node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON tests/native-tool-http.mjs
node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON tests/phase4-metrics.mjs
```

The loopback transport test uses OpenAI SDK 5.21.0 and verifies a successful correlated function call and a capability error. The evaluation harness uses seven frozen synthetic cases, ten measured repetitions per case and mode, and one warm-up per case. Selected tool names and arguments are fixture-authored. Dispatch counts represent calls to synthetic models, including upstream workers. Timings are local graph and fixture execution.

| Metric | Phase 3 direct | Phase 4 tools |
| --- | ---: | ---: |
| Model dispatches | 170 | 270 |
| Tool calls received / tool reads started | 0 / 0 | 100 / 80 |
| Scripted selection agreement | — | 100/100 |
| Correlated protocol round trips in tool-bearing workflows | — | 60/60 |
| Argument schema passes | — | 90/100 |
| Out-of-scope lookups rejected | — | 10/10 |
| Workflow completions | 70/70 | 60/70 |
| Final schema passes | 70/70 | 70/70 |
| Final evidence validation passes | 70/70 | 60/70 |
| Local p50 / p95 in the recorded run | 2.56 / 3.73 ms | 3.91 / 5.60 ms |

The ten native failures came from fabricated evidence citations in the adversarial fixture. The direct scenario used its valid direct-output fixture. For ordinary native runs, zero tool rounds added zero model dispatches, a single batch added one, and two sequential batches added two. The faulty final-response fixture incurred one corrective dispatch. The evaluation measures protocol behavior and guardrails. Hosted selection quality and inference latency remain unmeasured.

## Phase 5 voice strategy

Start with a synthetic voice replay that resolves each tool request from a verified candidate-session and attempt binding. Offer read-only access to approved interview questions and only the candidate turns allowed by that binding. Measure tool deadlines within the voice interaction budget and verify render-safe, evidence-backed observations. Before enabling any live voice path, verify event authenticity and attempt ownership, establish deduplication and retention rules, and keep observation review and hiring decisions with authorized humans.
