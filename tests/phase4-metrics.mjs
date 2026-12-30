import assert from 'node:assert/strict';
import { prepareInterview, reviewResume } from '../lib/agents/preparation.js';
import { graphValue } from '../lib/agents/runtime.js';
import { interviewPlanOutput } from '../lib/ai/workflowContracts.js';
import { questionInput, resumeInput, resumeText } from './fixtures/phase2.mjs';
import {
  evidenceTool, finalPlan, finish, fixtureModel, jobTool, nativeCall, offline, plannerOptions,
  requestCalls, toolEvents, toolResults,
} from './fixtures/native-tools.mjs';

const direct = { scope: offline, model: fixtureModel };
const resumePlan = { ...questionInput, resume: resumeText };
const reviewed = graphValue(await reviewResume(resumeInput, direct)).evidence;
const job = nativeCall(jobTool, ['Q1'], 'job_1');
const resume = nativeCall(evidenceTool, ['E1'], 'resume_1');
const denied = nativeCall(jobTool, ['Q99'], 'job_denied');
const invalid = nativeCall(jobTool, '{"ids":["Q1"],"candidateId":"fictional"}', 'job_invalid');
const tailored = finish(finalPlan({ evidence: ['E1'] }));
const badEvidence = { evidence: ['E9'] };
const fixtures = [
  { name: 'JD, zero tools', input: questionInput, rounds: [], final: [finish()] },
  { name: 'JD, exact requirement', input: questionInput, rounds: [[job]], final: [finish()] },
  { name: 'New resume, batched retrieval', input: resumePlan, rounds: [[job, resume]], final: [tailored] },
  { name: 'New resume, sequential retrieval', input: resumePlan, rounds: [[resume], [job]], final: [tailored] },
  { name: 'Reviewed resume, off-scope ID and recovery', input: { ...resumePlan, resumeEvidence: reviewed },
    rounds: [[denied], [resume]], final: [tailored] },
  { name: 'JD, extra argument and recovery', input: questionInput, rounds: [[invalid], [job]], final: [finish()] },
  { name: 'New resume, fabricated evidence citation', input: resumePlan,
    rounds: [[resume]], final: [finish(finalPlan(badEvidence)), finish(finalPlan(badEvidence))], failure: 'invalid_output' },
];

async function run(fixture, native) {
  const packets = [];
  const options = native
    ? plannerOptions([...fixture.rounds.map((batch) => requestCalls(...batch)), ...fixture.final], (payload) => packets.push(payload))
    : direct;
  const result = await prepareInterview(fixture.input, options);
  assert.equal(result.failure?.code, native ? fixture.failure : undefined);
  const calls = toolEvents(result);
  const expected = fixture.rounds.flat().map(({ id, function: { name } }) => ({ id, name }));
  const last = packets.at(-1);
  const requests = last?.messages.flatMap(({ tool_calls }) => tool_calls ?? []) ?? [];
  const replies = last ? toolResults(last) : [];
  const agreement = native && JSON.stringify(requests) === JSON.stringify(fixture.rounds.flat());
  const protocol = agreement && JSON.stringify(expected.map(({ id }) => id)) === JSON.stringify(replies.map(({ tool_call_id }) => tool_call_id));
  if (native) assert.equal(protocol, true);
  if (fixture.rounds.flat().includes(denied) && native) assert.equal(calls.filter(({ error }) => error === 'scope_denied').length, 1);
  const sentFinal = native ? fixture.final.at(-1).choices[0].message.content : null;
  return {
    dispatches: result.diagnostics.dispatchCount,
    toolRequests: calls.length,
    toolExecutions: calls.filter(({ executed }) => executed).length,
    matchingSelections: agreement ? expected.length : 0,
    protocolRoundTrip: protocol && expected.length ? 1 : 0,
    validArguments: calls.filter(({ error }) => error !== 'invalid_arguments').length,
    scopeRejections: calls.filter(({ error }) => error === 'scope_denied').length,
    completed: result.status === 'completed' ? 1 : 0,
    finalSchemaPassed: (native ? interviewPlanOutput.safeParse(JSON.parse(sentFinal)).success : result.status === 'completed') ? 1 : 0,
    finalEvidencePassed: result.status === 'completed' ? 1 : 0,
    durationMs: result.diagnostics.durationMs,
  };
}

const samples = { direct: [], native: [] };
const rounds = 10;
for (let index = -1; index < rounds; index++) {
  for (const fixture of fixtures) {
    for (const mode of index % 2 === 0 ? ['direct', 'native'] : ['native', 'direct']) {
      const metrics = await run(fixture, mode === 'native');
      if (index >= 0) samples[mode].push({ name: fixture.name, ...metrics });
    }
  }
}

function summarize(rows) {
  const durations = rows.map(({ durationMs }) => durationMs).sort((a, b) => a - b);
  const metrics = Object.keys(rows[0]).filter((key) => !['name', 'durationMs'].includes(key));
  return {
    runs: rows.length,
    ...Object.fromEntries(metrics.map((key) => [key, rows.reduce((total, row) => total + row[key], 0)])),
    p50Ms: durations[Math.ceil(durations.length * 0.5) - 1],
    p95Ms: durations[Math.ceil(durations.length * 0.95) - 1],
  };
}

console.log(JSON.stringify({
  fixtureRounds: rounds,
  direct: summarize(samples.direct),
  native: summarize(samples.native),
  cases: fixtures.map(({ name }) => ({
    name, direct: samples.direct.find((row) => row.name === name).dispatches,
    native: samples.native.find((row) => row.name === name).dispatches,
  })),
}, null, 2));
