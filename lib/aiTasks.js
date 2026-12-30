import { RunnableLambda, RunnablePassthrough } from '@langchain/core/runnables';
import { AsyncLocalStorageProviderSingleton } from '@langchain/core/singletons';
import { AIError, createOpenRouterModel, modelSettings } from './ai.js';
import { asEditableQuestions, asFeedback, createWorkflowChain } from './ai/chains.js';
import { resumeContext, supportedResumeEvidence, verifiedEvidence } from './ai/context.js';
import { settingsIssue } from './interviewSettings.js';
import { createOfflineModel } from './ai/offlineModel.js';

const MAX_WORKFLOW_MS = 45_000;

export function invokePrivately(chain, input, config = {}) {
  // Recruiter source text is private. Opt into safe counters only, never framework traces or verbose callbacks.
  if ([
    'LANGCHAIN_VERBOSE', 'LANGCHAIN_TRACING', 'LANGCHAIN_TRACING_V2',
    'LANGSMITH_TRACING', 'LANGSMITH_TRACING_V2', 'LANGSMITH_OTEL_ENABLED',
  ].some((name) => process.env[name]?.trim().toLowerCase() === 'true')) {
    throw new AIError('configuration');
  }
  return AsyncLocalStorageProviderSingleton.getInstance().run({ tracingEnabled: false }, () =>
    chain.invoke(input, { ...config, callbacks: [] }));
}

function privateInvoke(chain, input, signal) {
  const deadline = AbortSignal.timeout(MAX_WORKFLOW_MS);
  return invokePrivately(chain, input, { signal: signal ? AbortSignal.any([signal, deadline]) : deadline });
}

export function chainFactory({ offline, model, modelId, fewShot, delay, onDiagnostic, beforeDispatch } = {}) {
  const liveModel = offline ? null : model ?? createOpenRouterModel();
  const identifier = offline ? 'offline-fixture' : modelId ?? (model ? 'injected-model' : modelSettings().model);
  const report = onDiagnostic ?? (process.env.OPENROUTER_DIAGNOSTICS === 'true'
    ? (metadata) => console.info('interview_llm', metadata)
    : undefined);

  return (task) => createWorkflowChain(task, {
    model: offline ? createOfflineModel(task) : liveModel,
    modelId: identifier, fewShot, delay, onDiagnostic: report, beforeDispatch,
  });
}

export function reviewedEvidence(request) {
  if (request.resumeEvidence === undefined) return null;
  if (!request.resume) throw new AIError('invalid_context');
  const sources = resumeContext({ ...request, resumeText: request.resume });
  if (!request.resumeEvidence.every((item) => verifiedEvidence(sources, item))) {
    throw new AIError('invalid_context');
  }
  return request.resumeEvidence.filter((item) => supportedResumeEvidence(sources, item));
}

export function generateQuestions(input, options = {}) {
  const chain = chainFactory(options);
  const extractRequirements = chain('requirements');
  const extractResume = chain('resume');
  const plan = chain('interview');
  const verifyReviewedEvidence = RunnableLambda.from((request) => {
    if (settingsIssue(request.duration, request.settings)) throw new AIError('invalid_input');
    const evidence = reviewedEvidence(request);
    return evidence === null ? request : { ...request, resumeEvidence: evidence };
  });
  const selectEvidence = RunnableLambda.from(async (request, config) => {
    if (request.resumeEvidence !== undefined) return request.resumeEvidence;
    if (!request.resume) return [];
    return (await extractResume.invoke({ ...request, resumeText: request.resume }, config)).evidence;
  });
  const workflow = verifyReviewedEvidence
    .pipe(RunnablePassthrough.assign({ job: extractRequirements }))
    .pipe(RunnablePassthrough.assign({ resumeEvidence: selectEvidence }))
    .pipe(RunnableLambda.from(({ job, resumeEvidence, jobPosition, duration, type, settings }) => ({
      ...job, resumeEvidence, jobPosition, duration, type, settings,
    })))
    .pipe(plan)
    .pipe(RunnableLambda.from(asEditableQuestions));
  return privateInvoke(workflow, input, options.signal);
}

export function analyzeResume(input, options = {}) {
  return privateInvoke(chainFactory(options)('resume'), input, options.signal);
}

export function draftObservations(turns, options = {}) {
  const workflow = chainFactory(options)('observations').pipe(RunnableLambda.from(asFeedback));
  return privateInvoke(workflow, turns, options.signal);
}
