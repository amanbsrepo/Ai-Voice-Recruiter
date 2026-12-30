import { END, START, StateGraph } from '@langchain/langgraph';
import { AIError } from '../ai.js';
import { asFeedback } from '../ai/chains.js';
import { minimizeSource } from '../evidenceSafety.js';
import { transcriptTurnsSchema, validateObservations } from '../contracts.js';
import { channels, observationStateSchema } from './state.js';
import { createWorkers } from './workers.js';
import { executeGraph } from './runtime.js';

const insufficient = { evidenceStatus: 'insufficient', observations: [], followUps: [] };

export function hasCandidateEvidence(turns) {
  return turns.some(({ role, text }) => role === 'user' && minimizeSource(text).replaceAll('█', '').trim().length >= 8);
}

export function observeInterview(input, options = {}) {
  return executeGraph('observation', observationStateSchema, { turnRefs: [], draft: null }, (run) => {
    const workers = createWorkers(run, options);
    let turns;
    const graph = new StateGraph(channels(observationStateSchema))
      .addNode('initialize', run.node('initialize', () => {
        const parsed = transcriptTurnsSchema.safeParse(input);
        if (!parsed.success) return { failure: run.reject('invalid_input', 'initialize') };
        turns = parsed.data;
        const route = hasCandidateEvidence(turns) ? 'candidate_turns' : 'insufficient_input';
        run.route(route);
        return { route, turnRefs: turns.map(({ role }, index) => ({ turn: index + 1, role })) };
      }))
      .addNode('feedback', run.node('feedback', async (state) => {
        if (state.route !== 'candidate_turns' || state.draft) throw new AIError('invalid_transition');
        return { draft: await workers('feedback', turns) };
      }))
      .addNode('verify', run.node('verify', (state) => {
        if (!state.draft) throw new AIError('invalid_transition');
        if (state.draft.failure) return { failure: state.draft.failure };
        run.handoff('feedback', 'verify');
        if (state.draft.value.observations.some(({ turn }) => state.turnRefs[turn - 1]?.role !== 'user') ||
            !validateObservations(asFeedback(state.draft.value), turns)) {
          return { failure: run.reject('invalid_output', 'verify') };
        }
        return {};
      }))
      .addNode('finish', run.node('finish', (state) => {
        const empty = state.route === 'insufficient_input' || state.draft?.value?.evidenceStatus === 'insufficient';
        if (!state.failure && !empty && state.draft?.status !== 'completed') throw new AIError('invalid_transition');
        return run.terminal(state.failure, empty);
      }))
      .addEdge(START, 'initialize')
      .addConditionalEdges('initialize', (state) => state.route === 'candidate_turns' ? 'feedback' : 'finish',
        ['feedback', 'finish'])
      .addEdge('feedback', 'verify')
      .addEdge('verify', 'finish')
      .addEdge('finish', END)
      .compile();

    return { graph, project: (state) => asFeedback(state.draft?.value ?? insufficient) };
  }, options);
}
