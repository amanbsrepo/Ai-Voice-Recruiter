import assert from 'node:assert/strict';
import { AIMessage } from '@langchain/core/messages';
import { RunnableLambda } from '@langchain/core/runnables';
import { AIError } from '../lib/ai.js';
import { analyzeResume, draftObservations, generateQuestions } from '../lib/aiTasks.js';
import { prepareInterview, reviewResume } from '../lib/agents/preparation.js';
import { observeInterview } from '../lib/agents/observations.js';
import { feedbackSchema, questionsSchema, resumeEvidenceSchema } from '../lib/contracts.js';
import { questionInput, resumeInput, resumeText, taskOutput, turns } from './fixtures/phase2.mjs';

const scope = { kind: 'offline' };
const delay = async () => {};

function fixture(mode = 'valid') {
  const executions = new Set();
  let dispatches = 0;
  let planAttempts = 0;
  const model = RunnableLambda.from((prompt) => {
    const input = JSON.parse(prompt.toChatMessages().at(-1).content);
    const name = input.allowedTypes ? 'plan' : input.resume ? 'resume' : input.turns ? 'feedback' : 'job';
    executions.add(name);
    dispatches++;
    if (name === 'plan') planAttempts++;
    if (mode === 'timeout_once' && name === 'plan' && planAttempts === 1) {
      throw new AIError('provider', { retry: true, kind: 'provider_timeout' });
    }
    const output = taskOutput(input);
    if (mode === 'invalid_plan' && name === 'plan') output.interviewQuestions[0].requirementIds = ['Q99'];
    return new AIMessage({ content: JSON.stringify(output) });
  });
  return { model, stats: () => ({ dispatches, stages: [...executions] }) };
}

const reviewed = await analyzeResume(resumeInput, { model: fixture().model, delay });
const verifiedSource = reviewed.evidence.every(({ source, quote }) => resumeText.slice(source.start, source.end) === quote);
assert.equal(verifiedSource, true);

const cases = {
  jd_only: { direct: generateQuestions, graph: prepareInterview, input: questionInput, schema: questionsSchema },
  new_resume: {
    direct: generateQuestions, graph: prepareInterview, schema: questionsSchema, input: { ...questionInput, resume: resumeText },
  },
  reviewed_resume: {
    direct: generateQuestions, graph: prepareInterview, schema: questionsSchema,
    input: { ...questionInput, resume: resumeText, resumeEvidence: reviewed.evidence },
  },
  resume_review: { direct: analyzeResume, graph: reviewResume, input: resumeInput, schema: resumeEvidenceSchema },
  observations: { direct: draftObservations, graph: observeInterview, input: turns, schema: feedbackSchema },
  recovered_timeout: {
    direct: generateQuestions, graph: prepareInterview, input: questionInput, schema: questionsSchema, mode: 'timeout_once',
  },
  invalid_plan: {
    direct: generateQuestions, graph: prepareInterview, input: questionInput, schema: questionsSchema, mode: 'invalid_plan',
  },
};

async function run(configuration, testCase) {
  const provider = fixture(testCase.mode);
  const options = { model: provider.model, delay, scope };
  try {
    if (configuration === 'graph') {
      const result = await testCase.graph(testCase.input, options);
      assert.equal(result.diagnostics.dispatchCount, provider.stats().dispatches);
      return {
        ...provider.stats(), route: result.diagnostics.route, result: result.status, value: result.value,
        failure: result.failure?.code,
        workerNodes: result.diagnostics.events.filter(({ kind }) => kind === 'worker').length,
        validation: result.diagnostics.events.filter(({ kind }) => kind === 'attempt').map(({ status }) => status),
      };
    }
    const value = await testCase.direct(testCase.input, options);
    return { ...provider.stats(), result: 'completed', value };
  } catch (error) {
    if (error instanceof AIError) return { ...provider.stats(), result: 'failed', failure: error.code };
    throw error;
  }
}

const sample = {};
for (const [name, testCase] of Object.entries(cases)) {
  const { value: directValue, ...direct } = await run('direct', testCase);
  const { value: graphValue, ...graph } = await run('graph', testCase);
  assert.equal(direct.result, graph.result);
  assert.equal(direct.dispatches, graph.dispatches);
  assert.equal(direct.failure, graph.failure);
  assert.deepEqual(directValue, graphValue);
  sample[name] = {
    direct, graph, sameOutcome: true,
    schemaValidated: graph.result === 'completed' && testCase.schema.safeParse(graphValue).success,
  };
}

const measurements = {};
const rounds = 60;
for (const name of ['jd_only', 'new_resume']) {
  measurements[name] = {};
  for (const mode of ['direct', 'graph']) {
    for (let i = 0; i < 12; i++) await run(mode, cases[name]);
    const durations = [];
    for (let i = 0; i < rounds; i++) {
      const start = performance.now();
      await run(mode, cases[name]);
      durations.push(performance.now() - start);
    }
    durations.sort((a, b) => a - b);
    measurements[name][mode] = Number(durations[Math.floor(rounds / 2)].toFixed(3));
  }
}
console.log(JSON.stringify({ rounds, verifiedResumeExcerpts: reviewed.evidence.length, sample, medianLocalMs: measurements }, null, 2));
