import { randomUUID } from 'node:crypto';
import { AIError } from '../ai.js';
import { invokePrivately } from '../aiTasks.js';
import { budgetSchema, failureSchema, scopeSchema } from './state.js';

const fixedBudgets = {
  preparation: { maxSteps: 10, maxDispatches: 6, deadlineMs: 45_000 },
  resume_review: { maxSteps: 10, maxDispatches: 2, deadlineMs: 45_000 },
  observation: { maxSteps: 10, maxDispatches: 2, deadlineMs: 45_000 },
};

function failureCode(error) {
  if (error?.name === 'GraphRecursionError') return 'step_budget';
  if (error?.name === 'ZodError') return 'invalid_transition';
  if (error instanceof AIError) return error.kind ?? (error.code === 'provider' ? 'provider_failure' : error.code);
  return 'worker_error';
}

export async function executeGraph(workflow, schema, initial, build, options) {
  const runId = randomUUID();
  const scope = scopeSchema.safeParse(options.scope);
  const limits = fixedBudgets[workflow];
  const budget = budgetSchema.safeParse({ ...limits, ...options.budget });
  const permitted = budget.success && Object.keys(limits).every((key) => budget.data[key] <= limits[key]);
  const started = performance.now();
  const events = [];
  const visited = new Set();
  const workers = new Set();
  let dispatchCount = 0;
  let location = 'initialize';
  let route = 'pending';

  function emit(status, failure, value) {
    const diagnostics = {
      runId, workflow, route, status, failure, steps: visited.size, dispatchCount,
      durationMs: Math.round((performance.now() - started) * 100) / 100,
      events: events.slice(),
    };
    const report = options.onGraphDiagnostic ?? (process.env.OPENROUTER_DIAGNOSTICS === 'true'
      ? (entry) => console.info('interview_graph', entry) : undefined);
    report?.(diagnostics);
    return { status, ...(failure ? { failure } : { value }), diagnostics };
  }

  if (!scope.success || !permitted || (workflow === 'observation' && scope.data.kind !== 'offline')) {
    return emit('failed', { code: 'invalid_input', at: 'initialize' });
  }

  const deadline = AbortSignal.timeout(budget.data.deadlineMs);
  const signal = options.signal ? AbortSignal.any([options.signal, deadline]) : deadline;

  function fault(error, at) {
    const code = deadline.aborted ? 'deadline' : options.signal?.aborted ? 'cancelled' : failureCode(error);
    const parsed = failureSchema.safeParse({ code, at });
    return parsed.success ? parsed.data : { code: 'worker_error', at };
  }

  const run = {
    scope: Object.freeze(scope.data),
    fault,
    reject(code, at) { return fault(new AIError(code), at); },
    node(name, handler) {
      return async (state) => {
        location = name;
        if (signal.aborted) throw new AIError('cancelled');
        if (visited.has(name)) throw new AIError('invalid_transition');
        if (visited.size >= budget.data.maxSteps) throw new AIError('step_budget');
        visited.add(name);
        events.push({ kind: 'node', name });
        const current = schema.parse(state);
        if (current.status !== 'running' || current.runId !== runId || current.workflow !== workflow) {
          throw new AIError('invalid_transition');
        }
        const patch = await handler(current);
        if (['runId', 'workflow', 'scope', 'budget'].some((key) => Object.hasOwn(patch, key))) {
          throw new AIError('invalid_transition');
        }
        schema.parse({ ...current, ...patch });
        return patch;
      };
    },
    route(value) {
      route = value;
      events.push({ kind: 'route', route: value });
    },
    handoff(from, to) {
      events.push({ kind: 'handoff', from, to });
    },
    startWorker(name) {
      if (workers.has(name)) throw new AIError('invalid_transition');
      workers.add(name);
      events.push({ kind: 'worker', name });
    },
    reserveDispatch() {
      if (signal.aborted) throw new AIError('cancelled');
      if (dispatchCount >= budget.data.maxDispatches) throw new AIError('dispatch_budget');
      dispatchCount++;
    },
    recordAttempt(worker, { promptId, promptVersion, modelId, attempt, status, dispatched,
      durationMs, contextChars, promptChars, usage }) {
      events.push({
        kind: 'attempt', worker, promptId, promptVersion, modelId, attempt, status, dispatched,
        durationMs, contextChars, promptChars, ...(usage ? { usage } : {}),
      });
    },
    recordTool({ tool, call, durationMs, outcome, error, executed, remaining }) {
      events.push({
        kind: 'tool', runId, worker: 'plan', tool, call, durationMs, outcome, error,
        executed, modelDispatchCount: dispatchCount, remaining,
      });
    },
    terminal(failure, insufficient = false) {
      return {
        failure, status: failure ? 'failed' : insufficient ? 'insufficient_evidence' : 'completed',
        dispatchCount, steps: visited.size,
      };
    },
    signal,
  };

  try {
    const { graph, project } = build(run);
    const state = await invokePrivately(graph, schema.parse({
      runId, workflow, scope: scope.data, budget: budget.data, status: 'running', route: 'pending',
      failure: null, dispatchCount: 0, steps: 0, ...initial,
    }), { signal, recursionLimit: budget.data.maxSteps + 1 });

    const terminal = schema.parse(state);
    if (terminal.status === 'running' || (terminal.status === 'failed') !== Boolean(terminal.failure) ||
        terminal.steps !== visited.size || terminal.dispatchCount !== dispatchCount) {
      throw new AIError('invalid_transition');
    }
    if (terminal.failure) return emit('failed', terminal.failure);
    return emit(terminal.status, null, project(terminal));
  } catch (error) {
    return emit('failed', fault(error, location));
  }
}

export function graphValue(result) {
  if (result.status === 'failed') throw new AIError(result.failure.code);
  return result.value;
}
