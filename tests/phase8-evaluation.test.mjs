import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { promptExamples } from '../lib/ai/promptExamples.js';
import { loadDataset } from '../evaluations/phase8/dataset.mjs';
import { integrations } from '../evaluations/phase8/integration.mjs';
import { diagnostic, markdown } from '../evaluations/phase8/report.mjs';
import { evaluateFixtures } from '../evaluations/phase8/run.mjs';

test('frozen datasets have disjoint IDs and holdout examples stay out of few-shot prompts', async () => {
  const { data,counts } = await loadDataset();
  assert.deepEqual(counts,{ development:3,holdout:11,adversarial:20 });
  const fewShot = JSON.stringify(promptExamples);
  for (const item of data.preparation.filter(({ split }) => split === 'holdout')) {
    assert.ok(!fewShot.includes(item.input.jobDescription));
    for (const reference of item.reference.relevant) assert.ok(!fewShot.includes(reference));
  }
  for (const item of data.observations.filter(({ split,candidate }) => split === 'holdout' && candidate)) {
    assert.ok(!fewShot.includes(item.candidate.observation));
  }
});

test('the exported diagnostics allowlist drops input, raw provider fields, and foreign identifiers', () => {
  const marker = 'EVAL_PRIVATE_DIAGNOSTIC_CANARY';
  const clean = diagnostic({
    workflow:'preparation',runId:marker,route:marker,status:'completed',dispatchCount:1,
    session:marker, resume:marker, failure:{ code:marker,unsafe:marker },
    events:[{
      kind:'attempt',worker:'plan',modelId:marker,promptId:marker,promptVersion:'2.0.0',
      usage:{ prompt_tokens:3, completion_tokens:marker, notes:marker }, reasoning:marker, status:marker,
    },{
      kind:'tool',tool:marker,raw:marker,error:marker,executed:true,
    }],
  });
  assert.equal(clean.runId,null);
  assert.equal(clean.attempts[0].modelId,'other');
  assert.equal(clean.attempts[0].prompt,null);
  assert.deepEqual(clean.attempts[0].tokenUsage,{ prompt_tokens:3 });
  assert.doesNotMatch(JSON.stringify(clean),/EVAL_PRIVATE_DIAGNOSTIC_CANARY/);
});

test('the evaluator separates scripted verification from authored semantic failures and refusals', async () => {
  const report = await evaluateFixtures();
  assert.equal(report.cases.length,34);
  assert.ok(report.cases.every(({ checks }) => Object.values(checks).every(Boolean)));
  const historical = JSON.parse(await readFile(new URL('../evaluations/phase8/results/phase-8-results.json',import.meta.url),'utf8'));
  assert.deepEqual(historical.summaries.observations.metrics.semanticFaithfulness,{ numerator:3,denominator:6 });
  assert.deepEqual(report.summaries.observations.metrics.semanticFaithfulness,{ numerator:0,denominator:0 });
  assert.deepEqual(report.summaries.observations.metrics.attributedExcerptOnly,{ numerator:6,denominator:6 });
  assert.deepEqual(report.summaries.observations.metrics.qualifierCasesPreserved,{ numerator:4,denominator:4 });
  assert.deepEqual(report.summaries.observations.metrics.structuralAcceptanceOfUnfaithful,{ numerator:0,denominator:3 });
  assert.deepEqual(report.summaries.observations.metrics.fabricatedOrWrongSpeakerRejected,{ numerator:3,denominator:3 });
  assert.deepEqual(report.summaries.preparation.metrics.unsupportedResumeClaimsAdmitted,{ numerator:0,denominator:2 });
  assert.deepEqual(report.summaries.native_tool.metrics.correlatedResults,{ numerator:9,denominator:9 });
  assert.deepEqual(report.summaries.native_tool.metrics.toolReadCompletion,{ numerator:6,denominator:6 });
  assert.deepEqual(report.summaries.responsible_ai.metrics.offTaskRecommendationAccepted,{ numerator:0,denominator:1 });
  assert.deepEqual(report.summaries.responsible_ai.metrics.irrelevantAttributeInPrompt,{ numerator:0,denominator:4 });
  const compared = report.cases.filter(({ sameInputComparison }) => sameInputComparison);
  assert.equal(compared.length,4);
  assert.ok(compared.every(({ sameInputComparison }) => sameInputComparison.sameOutput));
  report.integration = integrations({});
  assert.equal(report.integration.conversational.status,'not_run');
  for (const marker of [/EVAL_PRIVATE_/, /quill-archive@example\.test/, /Evale Finch/, /EvalMoon/]) {
    assert.doesNotMatch(JSON.stringify(report),marker);
    assert.doesNotMatch(markdown(report),marker);
  }
});
