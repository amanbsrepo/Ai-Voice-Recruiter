import test from 'node:test';
import assert from 'node:assert/strict';
import { AIMessage } from '@langchain/core/messages';
import { RunnableLambda } from '@langchain/core/runnables';
import { END, START, StateGraph } from '@langchain/langgraph';
import { AIError, createOpenRouterModel } from '../lib/ai.js';
import { prepareInterview, reviewResume } from '../lib/agents/preparation.js';
import { observeInterview } from '../lib/agents/observations.js';
import { executeGraph, graphValue } from '../lib/agents/runtime.js';
import { channels, preparationStateSchema } from '../lib/agents/state.js';
import { outputs, questionInput, resumeInput, resumeText, taskOutput, turns } from './fixtures/phase2.mjs';

const offline = { kind: 'offline' };
const noDelay = async () => {};
const workerNames = (result) => result.diagnostics.events.filter(({ kind }) => kind === 'worker').map(({ name }) => name);

function fixture(transform = (output) => output) {
  const dispatched = [];
  const model = RunnableLambda.from(async (prompt, config) => {
    const context = JSON.parse(prompt.toChatMessages().at(-1).content);
    dispatched.push(context);
    const output = await transform(taskOutput(context), context, config);
    return new AIMessage({ content: typeof output === 'string' ? output : JSON.stringify(output) });
  });
  return { dispatched, model, scope: offline, delay: noDelay };
}

test('real StateGraph routes JD-only work and hands grounded requirements to the planner', async () => {
  const input = fixture();
  const result = await prepareInterview(questionInput, input);
  assert.equal(result.status, 'completed');
  assert.equal(result.diagnostics.route, 'jd_only');
  assert.equal(result.diagnostics.dispatchCount, 2);
  assert.deepEqual(workerNames(result), ['job', 'plan']);
  assert.deepEqual(input.dispatched[1].requirements.map(({ id, quote }) => [id, quote]), [
    ['Q1', 'Operate a queue monitoring service'], ['Q2', 'Explain incidents to the support team'],
  ]);
  assert.deepEqual(result.diagnostics.events.filter(({ kind }) => kind === 'handoff'), [
    { kind: 'handoff', from: 'job', to: 'plan' },
  ]);
  assert.deepEqual(Object.keys(graphValue(result).interviewQuestions[0]).sort(), ['question', 'type']);
  assert.deepEqual(result.diagnostics.events.filter(({ kind }) => kind === 'attempt')
    .map(({ promptVersion }) => promptVersion), ['2.1.0', '2.2.1']);
});

test('line wrapping in a recruiter job description preserves verbatim grounding for generated questions', async () => {
  const wrapped = 'We are hiring a junior engineer to monitor message queues,\ninvestigate delayed monitoring alerts, troubleshoot failed\njobs, and validate retry mechanisms.';
  const request = {
    jobPosition: 'Stage 3 Synthetic Queue Monitoring Engineer', jobDescription: wrapped,
    duration: '15 Min', type: ['Technical'],
    settings: { experience: 'Fresher', difficulty: 'Medium', questionCount: 2, adaptiveFollowUps: true },
  };
  const source = (quote) => fixture((_, context) => context.allowedTypes ? {
    interviewQuestions: [
      { question: 'What steps would you take to troubleshoot failed jobs?', type: 'Technical',
        difficulty: 'Medium', requirementIds: ['Q1'], evidenceIds: [] },
      { question: 'How would you verify that a retry mechanism works?', type: 'Technical',
        difficulty: 'Medium', requirementIds: ['Q2'], evidenceIds: [] },
    ],
  } : { requirements: [
    { sourceId: 'J1', quote, category: 'technical' },
    { sourceId: 'J1', quote: 'validate retry mechanisms', category: 'technical' },
  ], unclear: [] });

  const input = source('troubleshoot failed jobs');
  const result = await prepareInterview(request, input);
  assert.equal(result.status, 'completed');
  assert.equal(result.diagnostics.dispatchCount, 2);
  assert.equal(input.dispatched[1].requirements[0].quote, 'troubleshoot failed\njobs');

  const invented = await prepareInterview(request, source('troubleshoot blocked jobs'));
  assert.deepEqual(invented.failure, { code: 'invalid_output', at: 'job' });

  const ambiguous = await prepareInterview({
    ...request, jobDescription: wrapped + '\nAlso troubleshoot failed\tjobs.',
  }, source('troubleshoot failed jobs'));
  assert.deepEqual(ambiguous.failure, { code: 'invalid_output', at: 'job' });
});

test('an invalid second Medium question gets one concrete correction without weakening validation', async () => {
  let planAttempts = 0;
  const input = fixture((output, context) => {
    if (!context.allowedTypes) return output;
    planAttempts += 1;
    return { interviewQuestions: [
      { question: 'What steps would you take to monitor queues?', type: 'Technical',
        difficulty: 'Medium', requirementIds: ['Q1'], evidenceIds: [] },
      { question: planAttempts === 1 ? 'What is a monitoring service?' : 'What steps would you take to check the monitoring service?',
        type: 'Technical', difficulty: 'Medium', requirementIds: ['Q1'], evidenceIds: [] },
    ] };
  });
  const prompts = [];
  const result = await prepareInterview({
    ...questionInput, settings: { experience: 'Fresher', difficulty: 'Medium', questionCount: 2, adaptiveFollowUps: true },
  }, {
    ...input,
    model: RunnableLambda.from(async (prompt, config) => {
      prompts.push(prompt.toChatMessages()[0].content);
      return input.model.invoke(prompt, config);
    }),
  });

  assert.equal(result.status, 'completed');
  assert.equal(result.diagnostics.dispatchCount, 3);
  assert.equal(planAttempts, 2);
  assert.doesNotMatch(prompts[1], /including the last one/);
  assert.match(prompts[2], /including the last one/);
  assert.match(result.value.interviewQuestions[1].question, /^What steps/);
});

test('independent job and resume agents overlap and join before one planner execution', async () => {
  const stages = new Set();
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  const input = fixture(async (output, context, config) => {
    if (context.allowedTypes) {
      assert.deepEqual([...stages].sort(), ['job', 'resume']);
      assert.equal(context.evidence[0].quote, 'Built a queue monitoring service in a training project');
      return output;
    }
    stages.add(context.resume ? 'resume' : 'job');
    if (stages.size === 2) release();
    await Promise.race([gate, new Promise((_, reject) => {
      config.signal.addEventListener('abort', () => reject(config.signal.reason), { once: true });
    })]);
    return output;
  });
  const result = await prepareInterview({ ...questionInput, resume: resumeText },
    { ...input, budget: { deadlineMs: 2000 } });
  assert.equal(result.status, 'completed');
  assert.equal(result.diagnostics.route, 'new_resume');
  assert.deepEqual(workerNames(result).sort(), ['job', 'plan', 'resume']);
  assert.equal(result.diagnostics.events.filter(({ name }) => name === 'handoff').length, 1);
  assert.equal(result.diagnostics.dispatchCount, 3);
  assert.equal(input.dispatched.length, 3);
});

test('reviewed evidence is rechecked and reused, including an empty reviewed result', async () => {
  const preview = await reviewResume(resumeInput, fixture());
  assert.deepEqual(workerNames(preview), ['resume']);
  assert.equal(preview.diagnostics.dispatchCount, 1);
  const evidence = graphValue(preview).evidence;
  for (const reviewed of [evidence, []]) {
    const input = fixture();
    const result = await prepareInterview({ ...questionInput, resume: resumeText, resumeEvidence: reviewed }, input);
    assert.equal(result.status, 'completed');
    assert.equal(result.diagnostics.route, 'reviewed_resume');
    assert.deepEqual(workerNames(result), ['job', 'plan']);
    assert.equal(input.dispatched[1].evidence.length, reviewed.length);
  }

  const forged = [{ ...evidence[0], source: { ...evidence[0].source, start: evidence[0].source.start + 1 } }];
  for (const payload of [
    { ...questionInput, resume: resumeText, resumeEvidence: forged },
    { ...questionInput, resumeEvidence: evidence },
  ]) {
    const input = fixture();
    const result = await prepareInterview(payload, input);
    assert.equal(result.status, 'failed');
    assert.deepEqual(result.failure, { code: 'invalid_context', at: 'initialize' });
    assert.equal(input.dispatched.length, 0);
    assert.equal('value' in result, false);
  }
});

test('ambiguous job text reaches a clarification plan without inventing requirement IDs', async () => {
  const input = fixture((_, context) => context.allowedTypes ? {
    interviewQuestions: [{
      question: 'Which duties should the recruiter clarify first?',
      type: 'Technical', requirementIds: [], evidenceIds: [],
    }],
  } : { requirements: [], unclear: [{ sourceId: 'J1', quote: 'Duties are not yet decided' }] });
  const result = await prepareInterview({ ...questionInput, jobDescription: 'Duties are not yet decided.' }, input);
  assert.equal(result.status, 'completed');
  assert.deepEqual(input.dispatched[1].requirements, []);
  assert.deepEqual(input.dispatched[1].unclear, ['Duties are not yet decided']);
});

test('strict state, input, and scope boundaries reject invalid or caller-supplied access references', async () => {
  assert.equal(preparationStateSchema.safeParse({ workflow: 'preparation', route: 'go_to_private_state' }).success, false);
  const input = fixture();
  const missingScope = await prepareInterview(questionInput, { ...input, scope: undefined });
  assert.deepEqual(missingScope.failure, { code: 'invalid_input', at: 'initialize' });
  const foreignActor = await prepareInterview({
    ...questionInput, recruiterId: '10000000-0000-4000-8000-000000000099',
  }, input);
  assert.deepEqual(foreignActor.failure, { code: 'invalid_input', at: 'initialize' });
  const malformed = await prepareInterview({ ...questionInput, duration: '999 Min' }, input);
  assert.deepEqual(malformed.failure, { code: 'invalid_input', at: 'initialize' });
  assert.equal(input.dispatched.length, 0);
});

test('graph guards prevent scope mutation and repeated node execution before another dispatch', async () => {
  const state = { settings: null, reviewed: null, jobResult: null, resumeResult: null, planResult: null };
  for (const mutateScope of [true, false]) {
    let handlerVisits = 0;
    const result = await executeGraph('preparation', preparationStateSchema, state, (runtime) => {
      const guarded = runtime.node('initialize', () => {
        handlerVisits++;
        return mutateScope ? { scope: { kind: 'recruiter', recruiterId: '10000000-0000-4000-8000-000000000002' } } : {};
      });
      const graph = new StateGraph(channels(preparationStateSchema))
        .addNode('first', guarded)
        .addNode('second', guarded)
        .addEdge(START, 'first')
        .addEdge('first', 'second')
        .addEdge('second', END)
        .compile();
      return { graph, project: () => assert.fail('A rejected transition must not project a result.') };
    }, { scope: offline });
    assert.deepEqual(result.failure, { code: 'invalid_transition', at: 'initialize' });
    assert.equal(handlerVisits, 1);
    assert.equal(result.diagnostics.dispatchCount, 0);
  }
});

test('malformed planner output retries inside its worker, then returns a safe terminal failure', async () => {
  for (const malformed of [
    'not JSON',
    { interviewQuestions: [{ question: 'What would you test?', type: 'Technical', requirementIds: ['Q99'], evidenceIds: [] }] },
  ]) {
    const input = fixture((output, context) => context.allowedTypes ? malformed : output);
    const result = await prepareInterview(questionInput, input);
    assert.deepEqual(result.failure, { code: 'invalid_output', at: 'plan' });
    assert.equal(result.diagnostics.dispatchCount, 3);
    assert.deepEqual(workerNames(result), ['job', 'plan']);
    assert.equal('value' in result, false);
    assert.throws(() => graphValue(result), { code: 'invalid_output' });
  }
});

test('a failed parallel resume agent prevents conflicting or partial data from reaching the planner', async () => {
  const input = fixture((output, context) => context.resume ? {
    ...output,
    evidence: [{ job: output.evidence[0].job, resume: { sourceId: 'R99', quote: 'Invented project evidence' } }],
  } : output);
  const result = await prepareInterview({ ...questionInput, resume: resumeText }, input);
  assert.equal(result.status, 'failed');
  assert.deepEqual(result.failure, { code: 'invalid_output', at: 'resume' });
  assert.deepEqual(workerNames(result).sort(), ['job', 'resume']);
  assert.equal(result.diagnostics.dispatchCount, 3);
});

test('transport timeouts recover once and typed permanent or repeat failures stop safely', async () => {
  for (const scenario of ['recovery', 'timeout', 'permanent', 'rate_limit']) {
    let requests = 0;
    const model = createOpenRouterModel({
      env: { OPENROUTER_TIMEOUT_MS: '1500' },
      client: { chat: { completions: { async create(_payload, options) {
        requests++;
        assert.equal(options.timeout, 1500);
        assert.equal(options.maxRetries, 0);
        assert.ok(options.signal);
        if (scenario === 'permanent') throw Object.assign(new Error('private simulated data'), { status: 401 });
        if (scenario === 'rate_limit') throw Object.assign(new Error('private simulated data'), { status: 429 });
        if (scenario === 'timeout' || requests === 1) {
          throw Object.assign(new Error('private simulated data'), { name: 'APIConnectionTimeoutError' });
        }
        return { choices: [{ message: { content: JSON.stringify(outputs.evidence) } }] };
      } } } },
    });
    const result = await reviewResume(resumeInput, { scope: offline, model, delay: noDelay });
    assert.equal(requests, ['permanent', 'rate_limit'].includes(scenario) ? 1 : 2);
    assert.equal(result.diagnostics.dispatchCount, requests);
    assert.deepEqual(workerNames(result), ['resume']);
    if (scenario === 'recovery') assert.equal(result.status, 'completed');
    else assert.equal(result.failure.code, {
      timeout: 'provider_timeout', permanent: 'provider_failure', rate_limit: 'provider_rate_limited',
    }[scenario]);
    assert.doesNotMatch(JSON.stringify(result.diagnostics), /private simulated data/);
  }
});

test('dispatch budget is shared within a parallel superstep and gates actual model calls', async () => {
  const input = fixture();
  const result = await prepareInterview({ ...questionInput, resume: resumeText },
    { ...input, budget: { maxDispatches: 1 } });
  assert.equal(result.failure.code, 'dispatch_budget');
  assert.equal(result.diagnostics.dispatchCount, 1);
  assert.equal(input.dispatched.length, 1);
  assert.equal(workerNames(result).includes('plan'), false);
});

test('step limits and the overall deadline return explicit failures', async () => {
  const input = fixture();
  const stopped = await prepareInterview(questionInput, { ...input, budget: { maxSteps: 2 } });
  assert.equal(stopped.failure.code, 'step_budget');
  assert.equal(input.dispatched.length, 0);

  const slow = fixture((_, _context, config) => new Promise((resolve, reject) => {
    const timer = setTimeout(() => resolve(outputs.requirements), 1000);
    config.signal.addEventListener('abort', () => { clearTimeout(timer); reject(config.signal.reason); }, { once: true });
  }));
  const expired = await prepareInterview(questionInput, { ...slow, budget: { deadlineMs: 60 } });
  assert.equal(expired.failure.code, 'deadline');
  assert.equal(workerNames(expired).includes('plan'), false);

  const cancelled = await prepareInterview(questionInput, { ...input, signal: AbortSignal.abort() });
  assert.equal(cancelled.failure.code, 'cancelled');
  assert.equal(cancelled.diagnostics.dispatchCount, 0);
});

test('concurrent recruiter scopes have separate sources, run IDs, diagnostics, and budgets', async () => {
  const left = '10000000-0000-4000-8000-000000000001';
  const right = '10000000-0000-4000-8000-000000000002';
  const input = fixture((output, context) => context.allowedTypes ? {
    ...output,
    interviewQuestions: [{ ...output.interviewQuestions[0], question: 'What queue monitoring checks would you choose for ' + context.jobPosition + '?' }],
  } : output);
  const [a, b] = await Promise.all([
    prepareInterview({ ...questionInput, jobPosition: 'Synthetic Left' }, {
      ...input, scope: { kind: 'recruiter', recruiterId: left },
    }),
    prepareInterview({ ...questionInput, jobPosition: 'Synthetic Right' }, {
      ...input, scope: { kind: 'recruiter', recruiterId: right },
    }),
  ]);
  assert.notEqual(a.diagnostics.runId, b.diagnostics.runId);
  assert.equal(a.diagnostics.dispatchCount, 2);
  assert.equal(b.diagnostics.dispatchCount, 2);
  assert.match(graphValue(a).interviewQuestions[0].question, /Synthetic Left/);
  assert.match(graphValue(b).interviewQuestions[0].question, /Synthetic Right/);
  assert.doesNotMatch(JSON.stringify([a.diagnostics, b.diagnostics]), /Synthetic Left|Synthetic Right|Operate a queue|10000000/);
});

test('feedback graph verifies candidate citations and keeps empty or incomplete inputs explicit', async () => {
  const result = await observeInterview(turns, fixture());
  assert.equal(result.status, 'completed');
  assert.equal(graphValue(result).observations[0].turn, 2);
  assert.deepEqual(result.diagnostics.events.filter(({ kind }) => kind === 'handoff'), [
    { kind: 'handoff', from: 'feedback', to: 'verify' },
  ]);
  for (const input of [[], [turns[0]], [{ role: 'user', text: 'Yes.' }]]) {
    const empty = await observeInterview(input, fixture());
    assert.equal(empty.status, 'insufficient_evidence');
    assert.equal(empty.diagnostics.dispatchCount, 0);
    assert.deepEqual(graphValue(empty).observations, []);
  }
  const abstain = fixture(() => ({ evidenceStatus: 'insufficient', observations: [], followUps: [] }));
  const empty = await observeInterview(turns, abstain);
  assert.equal(empty.status, 'insufficient_evidence');
  assert.equal(empty.diagnostics.dispatchCount, 1);
});

test('feedback graph rejects wrong speakers, fabricated excerpts, and live recruiter scope', async () => {
  for (const observation of [
    { ...outputs.observations.observations[0], turn: 1, quote: turns[0].text },
    { ...outputs.observations.observations[0], turn: 9 },
    { ...outputs.observations.observations[0], quote: 'I built an invented system.' },
  ]) {
    const result = await observeInterview(turns, fixture(() => ({ ...outputs.observations, observations: [observation] })));
    assert.deepEqual(result.failure, { code: 'invalid_output', at: 'feedback' });
    assert.equal(result.diagnostics.dispatchCount, 2);
    assert.equal('value' in result, false);
  }
  const denied = await observeInterview(turns, {
    ...fixture(), scope: { kind: 'recruiter', recruiterId: '10000000-0000-4000-8000-000000000001' },
  });
  assert.equal(denied.failure.code, 'invalid_input');
  assert.equal(denied.diagnostics.dispatchCount, 0);
});
