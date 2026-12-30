import { END, START, StateGraph } from '@langchain/langgraph';
import { z } from 'zod';
import { AIError, freeLiveObservationModelId } from '../ai.js';
import { asFeedback, createWorkflowChain } from '../ai/chains.js';
import { localObservationModelId } from '../ai/localModel.js';
import { createOfflineModel } from '../ai/offlineModel.js';
import { prompts } from '../ai/prompts.js';
import { invokePrivately } from '../aiTasks.js';
import { transcriptTurnsSchema, validateObservations } from '../contracts.js';
import { CheckpointError, checkpointRuntime } from './checkpointStorage.js';
import { hasCandidateEvidence } from './observations.js';
import { channels } from './state.js';

const trustedLabel = 'Candidate response captured.';
const fixtureModelId = 'offline-fixture';
export const liveObservationModelIds = ['openai/gpt-5.4-mini', freeLiveObservationModelId, localObservationModelId];
const promptVersion = prompts.observations.version;
const phases = ['new','prepared','retry','drafted','completed','insufficient_evidence','failed'];
const nextStage = { new: 'prepare', prepared: 'draft', retry: 'draft', drafted: 'verify' };
const safeFailures = [
  'dispatch_budget', 'provider_timeout', 'provider_failure', 'provider_rate_limited',
  'provider_request_rejected', 'provider_reasoning_required', 'provider_authentication',
  'provider_quota', 'provider_policy', 'provider_routing', 'provider_unavailable', 'invalid_output', 'worker_error',
];
const recoverableFailures = new Set(['provider_rate_limited', 'provider_timeout', 'provider_unavailable']);
const evidenceReference = z.object({
  turn: z.number().int().min(1).max(120),
  id: z.string().uuid(),
  offset: z.number().int().min(0).max(2992),
  length: z.number().int().min(8).max(350),
}).strict();
const stateFieldsSchema = z.object({
  version: z.literal(1),
  attempt: z.string().uuid(),
  digest: z.string().regex(/^[a-f0-9]{64}$/),
  phase: z.enum(phases),
  dispatches: z.number().int().min(0).max(2),
  promptVersion: z.enum(['2.0.0', promptVersion]),
  modelId: z.enum([fixtureModelId, ...liveObservationModelIds]),
  references: z.array(evidenceReference).max(12),
  failure: z.enum(safeFailures).nullable(),
  retryDelaySeconds: z.number().int().min(30).max(86_400).optional(),
}).strict();
const stateSchema = stateFieldsSchema.superRefine((state, checks) => {
  if (['drafted','completed'].includes(state.phase) !== Boolean(state.references.length) ||
      ['retry','failed'].includes(state.phase) !== Boolean(state.failure)) {
    checks.addIssue({ code: 'custom', message: 'Inconsistent checkpoint state' });
  }
});

const snapshotSchema = z.array(z.object({
  id: z.string().uuid(), role: z.enum(['assistant','user']), text: z.string().min(1).max(3000),
}).strict()).min(1).max(120);
const result = (status, dispatchCount = 0, value) => ({ status, value, diagnostics: { dispatchCount } });

function projectDraft(draft, source) {
  const feedback = asFeedback(draft);
  if (!validateObservations(feedback, source.turns) || feedback.followUps.length) throw new AIError('invalid_output');
  return feedback.observations.map(({ turn, quote, observation }) => {
    const item = source.snapshot[turn - 1];
    if (observation !== trustedLabel) throw new AIError('invalid_output');
    return evidenceReference.parse({ turn, id: item.id, offset: item.text.indexOf(quote), length: quote.length });
  });
}

function restoreDraft(references, source) {
  const observations = references.map(({ turn, id, offset, length }) => {
    const item = source.snapshot[turn - 1];
    if (item?.id !== id || item.role !== 'user' || offset + length > item.text.length) {
      throw new CheckpointError('stale_source');
    }
    return { observation: trustedLabel, turn, quote: item.text.slice(offset, offset + length) };
  });
  const report = asFeedback({ evidenceStatus: 'supported', observations, followUps: [] });
  const verified = validateObservations(report, source.turns);
  if (!verified) throw new CheckpointError('invalid_checkpoint');
  return verified;
}

export function durableObservationsEnabled(env = process.env) {
  return env.NODE_ENV === 'development' && env.VOICE_PHASE6_LOCAL === 'true' &&
    env.VOICE_PHASE5_LOCAL === 'true' && env.NEXT_PUBLIC_PHASE1A_OFFLINE !== 'true' &&
    /^http:\/\/127\.0\.0\.1:[0-9]{1,5}\/?$/.test(env.NEXT_PUBLIC_SUPABASE_URL ?? '');
}

export async function runDurableObservation(scope, {
  storage = checkpointRuntime(), signal, pauseAfter, onStage, model = createOfflineModel('observations'),
  modelId = fixtureModelId, recruiterControlled = false, recovery,
} = {}) {
  const deadline = AbortSignal.timeout(45_000);
  const activeSignal = signal ? AbortSignal.any([signal, deadline]) : deadline;
  return storage.withAttempt(scope, async (thread) => {
    const { binding, saver } = thread;
    // A recruiter may finish a failed hosted draft on the local model. Any other model change is refused.
    const movesToLocal = Boolean(recovery) && modelId === localObservationModelId;
    function check(state) {
      const parsed = stateSchema.safeParse(state);
      if (!parsed.success || state.attempt !== binding.attemptId || state.digest !== binding.digest ||
          (state.modelId !== modelId && !(movesToLocal && state.phase === 'failed'))) {
        throw new CheckpointError('invalid_checkpoint');
      }
      return parsed.data;
    }
    function checkSnapshot(snapshot) {
      const state = check(snapshot.values);
      const next = nextStage[state.phase];
      if (next ? snapshot.next.length !== 1 || snapshot.next[0] !== next : snapshot.next.length !== 0) {
        throw new CheckpointError('invalid_checkpoint');
      }
      return state;
    }

    async function source() {
      if (activeSignal.aborted) throw new CheckpointError('cancelled');
      const data = await thread.load();
      if (data.attemptId !== binding.attemptId || data.digest !== binding.digest ||
        !Number.isInteger(data.dispatches) || data.dispatches < 0 || data.dispatches > 2) {
        throw new CheckpointError('invalid_checkpoint');
      }
      const parsed = snapshotSchema.safeParse(data.turns);
      if (!parsed.success) throw new CheckpointError('stale_source');
      const turns = transcriptTurnsSchema.safeParse(parsed.data.map(({ role, text }) => ({ role, text })));
      if (!turns.success) throw new CheckpointError('stale_source');
      return { snapshot: parsed.data, turns: turns.data, dispatches: data.dispatches };
    }

    const graph = new StateGraph(channels(stateFieldsSchema))
      .addNode('prepare', async (input) => {
        if (check(input).phase !== 'new') throw new CheckpointError('invalid_checkpoint');
        onStage?.('prepare');
        const { turns } = await source();
        return { phase: hasCandidateEvidence(turns) ? 'prepared' : 'insufficient_evidence' };
      })
      .addNode('draft', async (input) => {
        if (!['prepared','retry'].includes(check(input).phase)) throw new CheckpointError('invalid_checkpoint');
        onStage?.('draft');
        const current = await source();
        let dispatches = current.dispatches;
        if (dispatches >= 2) return { phase: 'failed', dispatches, failure: 'dispatch_budget' };
        try {
          const chain = createWorkflowChain('observations', {
            model, modelId, singleAttempt: dispatches + 1,
            async beforeDispatch() {
              if (activeSignal.aborted) throw new CheckpointError('cancelled');
              const reserved = await thread.reserve();
              if (reserved === null) throw new AIError('dispatch_budget');
              dispatches = reserved;
            },
          });
          const draft = await invokePrivately(chain, current.turns, { signal: activeSignal });
          if (draft.evidenceStatus === 'insufficient') return { phase: 'insufficient_evidence', dispatches, failure: null };
          return { phase: 'drafted', references: projectDraft(draft, current), dispatches, failure: null };
        } catch (error) {
          if (activeSignal.aborted || error instanceof CheckpointError) throw new CheckpointError('checkpoint_unavailable');
          const kind = error instanceof AIError && (recruiterControlled && error.retry && error.kind === 'provider_failure'
            ? 'provider_unavailable' : (error.kind ?? error.code));
          const failure = safeFailures.includes(kind) ? kind : 'worker_error';
          return { phase: !recruiterControlled && dispatches < 2 && (error?.retry || failure === 'invalid_output')
            ? 'retry' : 'failed', dispatches, failure,
            ...(failure === 'provider_rate_limited' ? { retryDelaySeconds: error.retryDelaySeconds ?? 30 } : {}) };
        }
      })
      .addNode('verify', async (input) => {
        const state = check(input);
        if (state.phase !== 'drafted') throw new CheckpointError('invalid_checkpoint');
        onStage?.('verify');
        restoreDraft(state.references, await source());
        return { phase: 'completed' };
      })
      .addEdge(START, 'prepare')
      .addConditionalEdges('prepare', (state) => state.phase === 'prepared' ? 'draft' : END, ['draft', END])
      .addConditionalEdges('draft', (state) => ({ retry: 'draft', drafted: 'verify' }[state.phase] ?? END), ['draft', 'verify', END])
      .addEdge('verify', END)
      .compile({ checkpointer: saver, ...(pauseAfter ? { interruptAfter: [pauseAfter] } : {}) });

    const config = {
      configurable: { thread_id: binding.threadId, checkpoint_ns: '' },
      signal: activeSignal, durability: 'sync', recursionLimit: 10,
    };
    const initialSource = await source();
    let saved = await graph.getState(config);
    const existing = Object.keys(saved.values).length > 0;
    if (existing) {
      const previous = checkSnapshot(saved);
      if (recovery && previous.phase === 'failed' && initialSource.dispatches === 1) {
        const eligible = recoverableFailures.has(previous.failure) || (recovery.legacy && previous.failure === 'provider_failure');
        if (!recruiterControlled || !eligible || saved.config.configurable.checkpoint_id !== recovery.checkpointId) {
          throw new CheckpointError('invalid_checkpoint');
        }
        // Appends a checkpoint and schedules draft without rewriting the failure history.
        await graph.updateState(config, { phase: 'retry', modelId }, 'draft');
        saved = await graph.getState(config);
        checkSnapshot(saved);
      }
    } else if (recovery) {
      throw new CheckpointError('invalid_checkpoint');
    }
    if (!existing || saved.next.length) {
      await invokePrivately(graph, existing ? null : {
        version: 1, attempt: binding.attemptId, digest: binding.digest, phase: 'new', dispatches: 0,
        promptVersion, modelId, references: [], failure: null,
      }, config);
      saved = await graph.getState(config);
    }
    const state = checkSnapshot(saved);
    const current = await source();
    if (saved.next.length) return result('paused', current.dispatches);
    if (!['completed','failed','insufficient_evidence'].includes(state.phase)) throw new CheckpointError('invalid_checkpoint');
    const report = state.phase === 'completed' ? restoreDraft(state.references, current) : undefined;
    if (!await thread.terminal(state.phase)) throw new CheckpointError('denied');
    return result(state.phase, current.dispatches, report);
  });
}
