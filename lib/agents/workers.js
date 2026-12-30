import { AIError, createOpenRouterModel, createOpenRouterToolTransport, modelSettings } from '../ai.js';
import { chainFactory } from '../aiTasks.js';
import { interviewPlanOutput, observationOutput } from '../ai/workflowContracts.js';
import { resumeEvidenceSchema } from '../contracts.js';
import { prompts } from '../ai/prompts.js';
import { requirementsSchema } from './state.js';
import { createOfflineToolTransport } from '../ai/offlineModel.js';
import { runToolPlanner, toolPrompt } from './toolPlanner.js';

const responsibilities = {
  job: { task: 'requirements', output: requirementsSchema },
  resume: { task: 'resume', output: resumeEvidenceSchema },
  plan: { task: 'interview', output: interviewPlanOutput },
  feedback: { task: 'observations', output: observationOutput },
};

export function createWorkers(run, options) {
  const offline = options.scope.kind === 'offline' || options.localFixture === true;
  const fixtureMode = offline && !options.model;
  const model = fixtureMode ? undefined : options.model ?? createOpenRouterModel();
  const modelId = (fixtureMode ? 'offline-fixture' : options.modelId ??
    (options.model ? 'injected-model' : modelSettings().model)).slice(0, 160);

  return async (name, input) => {
    run.startWorker(name);
    const { task, output } = responsibilities[name];
    const useTools = name === 'plan' && options.plannerMode === 'tools';
    const { id, version } = useTools ? toolPrompt : prompts[task];
    let workerModelId = useTools ? 'unconfigured' : modelId;
    let dispatches = 0;
    const provenance = (validation) => ({ promptId: id, promptVersion: version, modelId: workerModelId, dispatches, validation });
    const beforeDispatch = () => {
      run.reserveDispatch();
      dispatches++;
    };

    try {
      let value;
      if (useTools) {
        const transport = options.toolTransport ?? (offline ? createOfflineToolTransport() : createOpenRouterToolTransport());
        workerModelId = transport.modelId.slice(0, 160);
        value = await runToolPlanner(input, { run, transport, beforeDispatch, read: options.toolReader });
      } else {
        const chain = chainFactory({
          offline: fixtureMode, model, modelId, fewShot: options.fewShot, delay: options.delay, beforeDispatch,
          onDiagnostic: (entry) => run.recordAttempt(name, entry),
        })(task);
        value = await chain.invoke(input, { signal: AbortSignal.any([run.signal]) });
      }
      const validated = output.safeParse(value);
      if (!validated.success) throw new AIError('invalid_output');
      return { status: 'completed', value: validated.data, provenance: provenance('valid') };
    } catch (error) {
      const failure = run.fault(error, name);
      return {
        status: 'failed', failure,
        provenance: provenance(failure.code === 'invalid_output' ? 'invalid' : 'unavailable'),
      };
    }
  };
}
