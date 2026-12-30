import { Command, END, START, StateGraph, interrupt } from '@langchain/langgraph';
import { z } from 'zod/v4';
import { invokePrivately } from '../aiTasks.js';
import { CheckpointError, checkpointRuntime } from './checkpointStorage.js';
import { durableObservationsEnabled, runDurableObservation } from './durableObservations.js';
import { channels } from './state.js';
import { liveVoiceEnabled } from '../voice/liveConfig.js';

const fingerprint = z.string().regex(/^[a-f0-9]{64}$/);
const revision = z.number().int().min(1).max(3);
export const decisionInput = z.discriminatedUnion('action', [
  ...['approve','discard'].map((action) => z.strictObject({
    action: z.literal(action), version: revision, fingerprint, note: z.string().trim().min(1).max(400).optional(),
  })),
  z.strictObject({ action: z.literal('revise'), version: revision, fingerprint, replacement: z.uuid(),
    note: z.string().trim().min(1).max(400).optional() }),
  z.strictObject({ action: z.literal('resume'), version: revision, fingerprint }),
]);
const resumeResponse = z.strictObject({
  id: z.uuid(), action: z.enum(['approve','discard','revise']), version: revision, fingerprint, nextFingerprint: fingerprint.nullable(),
});
const reviewState = z.strictObject({
  reviewId: z.uuid(), version: revision, fingerprint,
  phase: z.enum(['waiting','approved','discarded']), lastDecision: z.uuid().nullable(),
});

export function observationReviewEnabled(env = process.env) {
  return liveVoiceEnabled(env) || (env.VOICE_PHASE7_LOCAL === 'true' && durableObservationsEnabled(env));
}

function hasInterrupt(saved, state) {
  const interruptions = saved.tasks.flatMap((task) => task.interrupts ?? []);
  const value = interruptions[0]?.value;
  return saved.next.length === 1 && saved.next[0] === 'review' && interruptions.length === 1 &&
    value?.reviewId === state.reviewId && value.version === state.version && value.fingerprint === state.fingerprint;
}

export async function runObservationReview(scope, { storage = checkpointRuntime(), signal, onStage } = {}) {
  return storage.withReview(scope, async ({ binding, saver, apply }) => {
    const decision = binding.decision && resumeResponse.parse(binding.decision);
    const config = { configurable: { thread_id: binding.threadId, checkpoint_ns: '' }, signal, durability: 'sync', recursionLimit: 8 };
    const graphed = new StateGraph(channels(reviewState))
      .addNode('review', (input) => {
        const state = reviewState.parse(input);
        if (state.phase !== 'waiting' || state.reviewId !== binding.reviewId) throw new CheckpointError('invalid_checkpoint');
        // The node may restart. Its only pre-interrupt operation is validating the checkpoint.
        const action = interrupt({
          reviewId: state.reviewId, version: state.version, fingerprint: state.fingerprint,
        }, { responseSchema: resumeResponse });
        if (!decision || action.id !== decision.id || action.action !== decision.action || action.version !== state.version ||
          action.fingerprint !== state.fingerprint || action.nextFingerprint !== decision.nextFingerprint) {
          throw new CheckpointError('invalid_decision');
        }
        onStage?.('validated_decision');
        if (action.action === 'revise') {
          return { version: state.version + 1, fingerprint: action.nextFingerprint, lastDecision: action.id };
        }
        return { phase: action.action === 'approve' ? 'approved' : 'discarded', lastDecision: action.id };
      })
      .addEdge(START, 'review')
      .addConditionalEdges('review', (state) => state.phase === 'waiting' ? 'review' : END, ['review', END])
      .compile({ checkpointer: saver });

    let saved = await graphed.getState(config);
    let state = Object.keys(saved.values).length ? reviewState.parse(saved.values) : null;
    if (state && state.reviewId !== binding.reviewId) throw new CheckpointError('invalid_checkpoint');
    if (!decision) {
      if (!state || !hasInterrupt(saved, state)) {
        await invokePrivately(graphed, state ? null : {
          reviewId: binding.reviewId, version: binding.version, fingerprint: binding.fingerprint,
          phase: 'waiting', lastDecision: null,
        }, config);
        saved = await graphed.getState(config);
        state = reviewState.parse(saved.values);
      }
      if (!hasInterrupt(saved, state) || state.version !== binding.version || state.fingerprint !== binding.fingerprint ||
        state.phase !== 'waiting' || state.lastDecision !== null) throw new CheckpointError('invalid_checkpoint');
      onStage?.('interrupted');
      return { status: await apply(), dispatches: binding.dispatches };
    }

    if (!state) throw new CheckpointError('invalid_checkpoint');
    if (state.lastDecision !== decision.id) {
      if (!hasInterrupt(saved, state) || state.phase !== 'waiting' || state.version !== decision.version ||
        state.fingerprint !== decision.fingerprint) throw new CheckpointError('invalid_checkpoint');
      await invokePrivately(graphed, new Command({ resume: decision }), config);
      saved = await graphed.getState(config);
      state = reviewState.parse(saved.values);
    }
    const valid = decision.action === 'revise'
      ? state.phase === 'waiting' && state.version === decision.version + 1 &&
        state.fingerprint === decision.nextFingerprint && hasInterrupt(saved, state)
      : state.phase === (decision.action === 'approve' ? 'approved' : 'discarded') && !saved.next.length &&
        state.version === decision.version && state.fingerprint === decision.fingerprint;
    if (!valid || state.lastDecision !== decision.id) throw new CheckpointError('invalid_checkpoint');
    return { status: await apply(decision.id), dispatches: binding.dispatches };
  });
}

export async function queueObservationReview(scope, snapshot, { storage = checkpointRuntime(), signal, draft } = {}) {
  let review = await storage.prepareReview(scope);
  let modelDispatches = 0;
  if (review.status === 'enrolled') {
    const result = await runDurableObservation(scope, { storage, signal, ...draft });
    modelDispatches = result.diagnostics.dispatchCount;
    if (result.status !== 'completed') return { status: result.status, modelDispatches };
    const references = result.value.observations.map(({ turn, quote }) => {
      const { id, text } = snapshot[turn - 1];
      const offset = text.indexOf(quote);
      if (offset < 0) throw new CheckpointError('stale_source');
      return { id, turn, start: [...text.slice(0,offset)].length + 1, length: [...quote].length };
    });
    review = await storage.prepareReview(scope, references);
  }
  if (review.status === 'preparing') {
    const outcome = await runObservationReview({ reviewId: review.reviewId, claim: scope.claim }, { storage, signal });
    return { status: outcome.status, modelDispatches: outcome.dispatches };
  }
  if (review.status === 'pending') return { status: 'pending', modelDispatches };
  throw new CheckpointError(review.status);
}
