# PostgreSQL checkpointing

Before Phase 6, PostgreSQL stored the voice attempt, progress, and finalized turns. LangGraph execution ended with the request. A retry could start observation drafting again. Phase 6 adds an opt-in persistent graph for the finalized observation stage. Preparation, resume review, the Phase 4 native-tool loop, and the standalone synthetic feedback path stay request-scoped. They work with request inputs that have no protected durable source reference.

```mermaid
flowchart LR
    A[Authorized Phase 5 attempt and publication lease] --> B[Resolve observation thread]
    B --> C[Verify finalized transcript identity]
    C --> D[Draft and verify observations]
    D <-->|Sync superstep checkpoints| E[Official PostgresSaver and private schema]
    D --> F[Rehydrate validated candidate-turn references]
    F --> G[Existing Phase 5 publication checks and unique report]
```

## Official integration

The project pins `@langchain/langgraph-checkpoint-postgres@1.1.0` and `pg@8.23.1`. Verification used Node 20.20.2, LangGraph 1.6.0, LangChain Core 1.3.3, the installed LangGraph checkpoint package 1.2.3, native PostgreSQL 18.4, and the isolated Supabase PostgreSQL 17 stack. The Next.js Node runtime uses a bounded pool and checks out one connection per observation execution. The official saver serializes its transactions through that scoped session. No runtime schema setup occurs. [PostgresSaver reference](https://reference.langchain.com/javascript/langchain-langgraph-checkpoint-postgres) · [LangGraph persistence](https://docs.langchain.com/oss/javascript/langgraph/persistence)

## Application state and checkpoint state

| State | Authority and scope |
| --- | --- |
| Application interview state | Phase 5 PostgreSQL records determine consent, authorization, finalized transcript order and content, attempt status, and publication |
| Request state | The other graphs keep their source input, messages, and worker results only during execution |
| Checkpoint memory | A versioned observation thread stores graph progress, retry accounting, and validated references for one attempt |
| Cross-thread memory | Absent. Candidate history and workflow outputs are unavailable to other threads |

The server derives the thread from a verified Phase 5 publication lease. A random thread ID under `observation:v1` is associated with a single attempt, a digest of the ordered authoritative turn snapshot, timestamps, and execution status. The API accepts no checkpoint ID or thread ID. The private saver tables use row-level policies that require the same thread and still-valid lease on the scoped database session. The runtime database role has no schema setup privileges, direct transcript reads, or general application table grants.

## Resume and recovery

The graph uses synchronous durability for the prepare, draft, and verify stages. A static test breakpoint ends the first process after a completed stage. A fresh process gets a new Phase 5 lease, opens the authorized thread, loads the native checkpoint, and invokes the same graph with null input. There is no application approval interrupt. A transient drafting failure can retry if the thread has a dispatch left. A process can replay an unfinished node if it exits before the native write commits. [LangGraph durability and replay](https://docs.langchain.com/oss/javascript/langgraph/durable-execution) · [LangGraph static breakpoints](https://docs.langchain.com/oss/javascript/langgraph/interrupts)

PostgreSQL reserves each model dispatch before the worker runs. The budget is two dispatches across the thread, and a lost request can consume a reservation before its response is checkpointed. The active invocation time limit is 45 seconds. The original 60-second Phase 5 publication lease and an advisory lock limit concurrent recovery. The application checks restored stage transitions, transcript identity, and candidate citations. A stale lease cannot publish, and the existing unique report constraint protects the externally visible result.

## Privacy and retention

The graph persists stage and budget metadata, the workflow and prompt versions, a synthetic model identifier, safe failure codes, and validated turn ID and quote offset references. Its pilot report uses the existing fixed observation wording. It rehydrates the exact cited text from the authorized transcript for publication. Raw transcript text, model messages, raw provider responses, invitation tokens, and lease credentials never become graph inputs or checkpoint channels. Tests inspected actual checkpoint JSON, native blobs, and pending writes for synthetic transcript and credential canaries.

Thread expiry is bounded by the candidate session and the seven-day pilot data window. Access closes on publication, revocation, or expiry. Deleting the parent interview or attempt cascades through the thread registry to native checkpoints, blobs, and pending writes. For explicit deletion, a local administrator can delete the authorized thread row from `agent_checkpoint.threads`. The administrator can use `select agent_checkpoint.purge_expired();` for expired or revoked threads and the Phase 5 purge for transcript retention. There is no scheduled cleanup in Phase 6.

## Isolated setup and verification

Use the [Phase 5 local setup](voice-pilot.md) with a disposable Supabase instance and synthetic interviews. Apply repository migrations through `20261222000500_agent_checkpoint_threads.sql` to that instance. Then point `VOICE_PHASE6_SETUP_DATABASE_URL` at its loopback PostgreSQL endpoint using the local schema owner, and run the one-time setup script. The script applies the pinned package’s official schema and the versioned RLS and foreign key setup.

```sh
node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON scripts/setup-checkpoints.mjs
```

The migration grants the private schema privileges to `voice_checkpoint_runtime` and creates the role with login disabled. In an administrator session on the disposable database, provision a local password through the environment.

```sql
\getenv checkpoint_password VOICE_PHASE6_RUNTIME_PASSWORD
alter role voice_checkpoint_runtime login password :'checkpoint_password';
\unset checkpoint_password
```

Start Next.js on loopback with the Phase 5 pilot active, `VOICE_PHASE6_LOCAL=true`, and `VOICE_PHASE6_DATABASE_URL` pointing to the same local database under the dedicated runtime role. Use a `postgresql://` URL with a literal `127.0.0.1` host, explicit port, credentials, and database name. Keep the setup credential out of the Next.js process. The pilot is disabled in production and accepts no hosted checkpoint URL.

```sh
npm test
bash tests/postgres/run.sh
npm run lint
NEXT_TELEMETRY_DISABLED=1 npm run build
```

`tests/postgres/run.sh` creates a temporary PostgreSQL cluster on a private Unix socket, installs the official schema, and runs the fresh-process checkpoint fixtures alongside the existing RLS tests. With the local pilot running, `tests/phase5-http.mjs` exercises HTTP replay and finalization using the real Supabase and checkpoint stores. Chrome can exercise the same path by redeeming a synthetic invitation, simulating an answer, and ending the interview.

## Measured synthetic results

| Scenario | Observed result |
| --- | --- |
| Uninterrupted request-scoped and persistent drafting | Both produced the same validated draft with one model dispatch |
| Process restarted after drafting | The new process ran verification only. Total model dispatches remained one |
| Transient failure followed by a fresh process | The new process retried drafting and verified the result. Total dispatches reached two |
| Reservation spent before output | The next process failed within the two-dispatch budget |
| Invalid checkpoint or removed or modified source | The workflow refused to resume |
| Revocation, expiry, or another attempt’s lease | Access was denied |
| Concurrent resume or duplicate publication | The second resume was blocked and one report persisted |

In the recorded native run, the uninterrupted request-scoped and persistent fixtures took 18.43 ms and 19.98 ms. The restored thread held 4,254 bytes of checkpoint JSON, metadata, and blob payloads before PostgreSQL storage overhead. Median native checkpoint writes took 1.86 ms across 29 operations. Median pending writes took 0.74 ms across 22 operations. Median checkpoint lookup or restore took 0.68 ms across 32 operations. These measurements use deterministic synthetic outputs and local PostgreSQL. Hosted model and voice latency remain unmeasured.

## Phase 7 integration strategy

Future recruiter approval can use a separate workflow version with server-authorized LangGraph interrupts and explicit approval, rejection, and revision actions. Keep the application audit record and ownership check authoritative before resume. Preserve per-thread budgets, define which actions require the recruiter role, and enforce idempotent publication before enabling downstream mutations. Phase 6 contains only synthetic static breakpoints for recovery verification.
