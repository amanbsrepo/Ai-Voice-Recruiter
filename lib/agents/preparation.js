import { END, START, StateGraph } from '@langchain/langgraph';
import { AIError } from '../ai.js';
import { asEditableQuestions } from '../ai/chains.js';
import { settingsIssue } from '../interviewSettings.js';
import { reviewedEvidence } from '../aiTasks.js';
import { questionRequestSchema, resumeRequestSchema } from '../contracts.js';
import { channels, preparationStateSchema } from './state.js';
import { createWorkers } from './workers.js';
import { executeGraph } from './runtime.js';

const initial = { settings: null, reviewed: null, jobResult: null, resumeResult: null, planResult: null };

function runPreparation(workflow, input, options) {
  return executeGraph(workflow, preparationStateSchema, initial, (run) => {
    const workers = createWorkers(run, options);
    let request;
    const graph = new StateGraph(channels(preparationStateSchema))
      .addNode('initialize', run.node('initialize', () => {
        const schema = workflow === 'preparation' ? questionRequestSchema : resumeRequestSchema;
        const parsed = schema.safeParse(input);
        if (!parsed.success) return { failure: run.reject('invalid_input', 'initialize') };
        request = parsed.data;
        if (workflow === 'resume_review') return {};

        if (settingsIssue(request.duration, request.settings)) return { failure: run.reject('invalid_input', 'initialize') };

        try {
          return {
            settings: { duration: request.duration, types: request.type, configuration: request.settings },
            reviewed: reviewedEvidence(request),
          };
        } catch (error) {
          return { failure: run.fault(error, 'initialize') };
        }
      }))
      .addNode('supervisor', run.node('supervisor', (state) => {
        if (state.failure || state.route !== 'pending') throw new AIError('invalid_transition');
        const route = workflow === 'resume_review' ? 'resume_review' :
          state.reviewed !== null ? 'reviewed_resume' : request.resume ? 'new_resume' : 'jd_only';
        run.route(route);
        return { route };
      }))
      .addNode('job', run.node('job', async (state) => {
        if (!['jd_only', 'reviewed_resume', 'new_resume'].includes(state.route) || state.jobResult) {
          throw new AIError('invalid_transition');
        }
        return { jobResult: await workers('job', { jobPosition: request.jobPosition, jobDescription: request.jobDescription }) };
      }))
      .addNode('resume', run.node('resume', async (state) => {
        if (!['new_resume', 'resume_review'].includes(state.route) || state.resumeResult) {
          throw new AIError('invalid_transition');
        }
        return { resumeResult: await workers('resume', {
          jobPosition: request.jobPosition,
          jobDescription: request.jobDescription,
          resumeText: workflow === 'resume_review' ? request.resumeText : request.resume,
        }) };
      }))
      .addNode('handoff', run.node('handoff', (state) => {
        const failure = state.jobResult?.failure ?? state.resumeResult?.failure;
        if (failure) return { failure };

        if (state.route === 'resume_review') {
          if (state.resumeResult?.status !== 'completed') throw new AIError('invalid_transition');
          run.handoff('resume', 'finish');
          return {};
        }
        if (state.jobResult?.status !== 'completed' ||
            (state.route === 'new_resume' && state.resumeResult?.status !== 'completed') ||
            (state.route === 'reviewed_resume' && state.reviewed === null)) throw new AIError('invalid_transition');

        run.handoff('job', 'plan');
        if (state.route === 'reviewed_resume') run.handoff('reviewed_resume', 'plan');
        else if (state.route === 'new_resume') run.handoff('resume', 'plan');
        return {};
      }))
      .addNode('plan', run.node('plan', async (state) => {
        if (state.failure || state.jobResult?.status !== 'completed' || !state.settings || state.planResult) {
          throw new AIError('invalid_transition');
        }
        return { planResult: await workers('plan', {
          ...state.jobResult.value,
          resumeEvidence: state.reviewed ?? state.resumeResult?.value?.evidence ?? [],
          jobPosition: request.jobPosition,
          duration: state.settings.duration,
          type: state.settings.types,
          settings: state.settings.configuration,
        }) };
      }))
      .addNode('finish', run.node('finish', (state) => {
        const failure = state.failure ?? state.planResult?.failure ?? null;
        const result = workflow === 'resume_review' ? state.resumeResult : state.planResult;
        if (!failure && result?.status !== 'completed') throw new AIError('invalid_transition');
        return run.terminal(failure);
      }))
      .addEdge(START, 'initialize')
      .addConditionalEdges('initialize', (state) => state.failure ? 'finish' : 'supervisor', ['finish', 'supervisor'])
      .addConditionalEdges('supervisor', (state) => {
        if (state.route === 'new_resume') return ['job', 'resume'];
        if (state.route === 'resume_review') return 'resume';
        if (['jd_only', 'reviewed_resume'].includes(state.route)) return 'job';
        throw new AIError('invalid_transition');
      }, ['job', 'resume'])
      .addEdge('job', 'handoff')
      .addEdge('resume', 'handoff')
      .addConditionalEdges('handoff', (state) => state.failure || workflow === 'resume_review' ? 'finish' : 'plan',
        ['finish', 'plan'])
      .addEdge('plan', 'finish')
      .addEdge('finish', END)
      .compile();

    return { graph, project: (state) => workflow === 'resume_review'
      ? state.resumeResult.value : asEditableQuestions(state.planResult.value) };
  }, options);
}

export function prepareInterview(input, options = {}) {
  return runPreparation('preparation', input, options);
}

export function reviewResume(input, options = {}) {
  return runPreparation('resume_review', input, options);
}
