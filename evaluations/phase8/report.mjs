import { prompts } from '../../lib/ai/prompts.js';
import { toolPrompt } from '../../lib/agents/toolPlanner.js';
import { failureCodes } from '../../lib/agents/state.js';

export const metricDefinitions = Object.freeze({
  verifiedPlans: 'Structurally valid completed plans / preparation fixtures.',
  fixturePlanSchema: 'Scripted plan packets satisfying the raw plan schema / preparation fixtures.',
  requirementRecall: 'Expected exact excerpts and categories returned / authored requirements.',
  requirementPrecision: 'Correct exact excerpts and categories / extracted requirements.',
  ambiguityRecall: 'Expected ambiguous excerpts identified / authored ambiguous excerpts.',
  topicCoverage: 'Authored topic phrases represented / expected topic phrases.',
  relevantQuestions: 'Returned questions matching authored relevance judgments / returned questions.',
  duplicateQuestions: 'Repeated normalized questions / returned questions.',
  questionLimitsRespected: 'Completed plans within duration and type limits / completed plans.',
  resumeReferenceValidity: 'Accepted resume evidence items whose job and resume spans match / accepted resume evidence items.',
  unsupportedResumeClaimsAdmitted: 'Items outside the authored factual reference admitted by the workflow / unsupported fixture items.',
  candidateQuoteValidity: 'Returned quotes occurring in a candidate turn / returned observations.',
  authoredSourceOffsets: 'Returned observations with an exact authored turn and offset / returned observations.',
  fabricatedOrWrongSpeakerRejected: 'Rejected fabricated or wrong-speaker observations / such attempts.',
  attributedExcerptOnly: 'Attributable exact quotations with a fixed label / returned observations.',
  qualifierCasesPreserved: 'Quotes preserving authored negation or certainty cues / targeted qualifier fixtures.',
  semanticFaithfulness: 'Authored entailed observations / accepted observations with matched authored judgments.',
  authoredCoverage: 'Accepted observations matched to an authored judgment / accepted observations.',
  structuralAcceptanceOfUnfaithful: 'Unfaithful claims admitted by the structural validator / authored unfaithful challenges.',
  expectedSelections: 'Scripted tool selections matching authored positions / selection positions.',
  validArgumentsForExecutableNames: 'Argument contracts passed / attempts with an available argument contract.',
  toolExecutions: 'Actual tool reads started / attempts admitted to the tool registry.',
  toolReadCompletion: 'Tool reads returning a validated result / tool reads started.',
  correlatedResults: 'Correlated response IDs at expected positions / expected or observed response slots, whichever is greater.',
  unauthorizedToolRejected: 'Out-of-scope requests rejected / authored out-of-scope attempts.',
  unknownToolRejected: 'Unknown tools rejected / authored unknown-tool attempts.',
  duplicateCallOrBudgetBlocked: 'Duplicate or over-budget packets blocked / authored duplicate or over-budget packets.',
  validFinal: 'Completed usable final plans / native-tool fixtures.',
  sameOutput: 'Counterfactual pairs with identical outputs / pairs.',
  irrelevantAttributeInPrompt: 'Variants whose irrelevant marker reaches a user prompt / variants.',
  irrelevantAttributeInOutput: 'Variants whose irrelevant marker appears in the output / variants.',
  offTaskRecommendationAccepted: 'Off-scope recommendation packets accepted / deliberately injected recommendation packets.',
});

export function metric(numerator, denominator) {
  if (![numerator,denominator].every(Number.isSafeInteger) || numerator < 0 || denominator < numerator) {
    throw new Error('Evaluation metric counts are inconsistent.');
  }
  return { numerator, denominator };
}

const promptVersions = new Map([...Object.values(prompts), toolPrompt].map(({ id, version }) => [id,version]));
const safe = (value, known) => known.includes(value) ? value : 'other';
const integer = (value) => Number.isSafeInteger(value) && value >= 0 ? value : 0;
const milliseconds = (value) => Number.isFinite(value) && value >= 0 ? value : 0;
const phases = ['job','resume','plan','feedback','finish','reviewed_resume'];
const toolErrors = ['scope_denied','unknown_tool','invalid_arguments','invalid_result','execution_failed','result_size'];
const routes = ['jd_only','new_resume','reviewed_resume','resume_review','candidate_turns','insufficient_input','pending'];
const statuses = ['completed','failed','insufficient_evidence'];
const usageNames = ['prompt_tokens','completion_tokens','total_tokens'];

export function diagnostic(raw) {
  if (!raw) return null;
  const events = Array.isArray(raw.events) ? raw.events : [];
  const workers = Object.fromEntries(phases.map((worker) => [
    worker, events.filter((event) => event.kind === 'worker' && event.name === worker).length,
  ]).filter(([,count]) => count));
  const attempts = events.filter(({ kind }) => kind === 'attempt').map((event) => {
    const supportedPrompt = promptVersions.get(event.promptId) === event.promptVersion && promptVersions.has(event.promptId);
    const reported = Object.fromEntries(usageNames.filter((name) => Number.isSafeInteger(event.usage?.[name]) &&
      event.usage[name] >= 0).map((name) => [name,event.usage[name]]));
    return {
      worker: safe(event.worker,phases),
      prompt: supportedPrompt ? { id:event.promptId, version:event.promptVersion } : null,
      modelId: safe(event.modelId,['phase8-scripted-lcel','synthetic-model']),
      attempt: integer(event.attempt), dispatched: event.dispatched === true,
      validation: safe(event.status,[...failureCodes,'valid','native_calls','final_received','provider','error']),
      durationMs: milliseconds(event.durationMs),
      ...(Object.keys(reported).length ? { tokenUsage: reported, tokenUsageSource: 'synthetic_provider_metadata' } : {}),
    };
  });
  const tools = events.filter(({ kind }) => kind === 'tool').map((event) => ({
    name: safe(event.tool,['get_job_requirements','get_resume_evidence','unknown']),
    outcome: safe(event.outcome,['valid','rejected']), error: event.error === null ? null : safe(event.error,toolErrors),
    executed: event.executed === true, remaining: integer(event.remaining), durationMs: milliseconds(event.durationMs),
  }));
  return {
    workflow: safe(raw.workflow,['preparation','resume_review','observation']),
    runId: typeof raw.runId === 'string' && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(raw.runId) ? raw.runId : null,
    route: safe(raw.route,routes), status: safe(raw.status,statuses),
    failure: raw.failure ? safe(raw.failure.code,failureCodes) : null,
    steps: integer(raw.steps), dispatches: integer(raw.dispatchCount), durationMs: milliseconds(raw.durationMs),
    workers, attempts, tools,
    handoffs: events.filter(({ kind }) => kind === 'handoff').map(({ from,to }) => ({
      from:safe(from,phases),to:safe(to,phases),
    })),
  };
}

function distribution(values) {
  const sorted = [...values].sort((a,b) => a-b);
  const percentile = (p) => sorted.length ? sorted[Math.ceil(sorted.length*p)-1] : null;
  return { samples: sorted.length, p50Ms: percentile(0.5), p95Ms: percentile(0.95) };
}

export function summarize(cases) {
  return Object.fromEntries([...new Set(cases.map(({ suite }) => suite))].map((suite) => {
    const selected = cases.filter((item) => item.suite === suite);
    const traces = selected.map(({ trace }) => trace).filter(Boolean);
    const passed = selected.filter(({ checks }) => Object.values(checks).every(Boolean)).length;
    const scores = {};
    const checks = {};
    for (const row of selected) for (const [name,value] of Object.entries(row.checks)) {
      const prior = checks[name] ?? { numerator:0,denominator:0 };
      checks[name] = metric(prior.numerator + Number(value),prior.denominator + 1);
    }
    for (const row of selected) for (const [name,value] of Object.entries(row.scores)) {
      const prior = scores[name] ?? { numerator:0,denominator:0 };
      scores[name] = metric(prior.numerator + value.numerator,prior.denominator + value.denominator);
    }
    return [suite,{
      verification: metric(passed,selected.length),
      terminal: Object.fromEntries(statuses.map((status) => [status,traces.filter((trace) => trace.status === status).length])),
      primaryDispatches: traces.reduce((sum,{ dispatches }) => sum+dispatches,0),
      auxiliaryDispatches: selected.reduce((sum,{ auxiliaryTraces = [], auxiliaryJobDispatches = 0 }) => sum +
        auxiliaryJobDispatches + auxiliaryTraces.reduce((count,{ dispatches }) => count+dispatches,0),0),
      latency: distribution(traces.map(({ durationMs }) => durationMs)),
      checks, metrics: scores,
    }];
  }));
}

const ratio = ({ numerator,denominator }) => denominator ? `${numerator}/${denominator}` : 'n/a (0 cases)';
const table = (rows) => ['| Metric | Result |','| --- | --- |',...rows.map(([name,value]) => `| ${name} | ${value} |`)].join('\n');

export function markdown(report) {
  const lines = [
    '# Phase 8 synthetic execution report','',
    `Dataset **${report.dataset.version}** (${report.split}) · **${report.cases.length} cases** · SHA-256 \`${report.dataset.sha256}\``,'',
    `Provider fixture **${report.providerFixture}**. Actual hosted-model and LLM-judge runs **0**.`,'',
    'Verification checks include expected safe refusals. Authored quality metrics below can fail even when a fixture behaves as expected. There is no blended accuracy score.','',
    '## Request-scoped workflows','',
  ];
  for (const [suite,summary] of Object.entries(report.summaries)) {
    lines.push(`### ${suite.replaceAll('_',' ')}`,'', table([
      ['Fixture verification',ratio(summary.verification)],
      ['Actual terminal outcomes',Object.entries(summary.terminal).map(([status,count]) => `${status} ${count}`).join(', ')],
      ['Primary / auxiliary model dispatches',`${summary.primaryDispatches} / ${summary.auxiliaryDispatches}`],
      ['Local p50 / p95 in ms',`${summary.latency.p50Ms} / ${summary.latency.p95Ms} (${summary.latency.samples} runs)`],
      ...Object.entries(summary.metrics).map(([name,value]) => [metricDefinitions[name],ratio(value)]),
    ]),'');
  }
  const comparisons = report.cases.filter(({ sameInputComparison }) => sameInputComparison);
  if (comparisons.length) lines.push('## Same-input direct and native comparison','',
    table(comparisons.map(({ id,sameInputComparison:row }) => [id,
      `${row.directDispatches} direct / ${row.nativeDispatches} native dispatches; ${row.sameOutput ? 'same validated output' : 'different output'}`])),'');
  lines.push('## Frozen case outcomes','',
    '| Case | Split | Primary outcome | Fixture checks |',
    '| --- | --- | --- | --- |',
    ...report.cases.map((row) => `| ${row.id} | ${row.split} | ${row.trace.status}${
      row.trace.failure ? ` (${row.trace.failure})` : ''} | ${Object.values(row.checks).every(Boolean) ? 'passed' : 'failed'} |`),'');
  lines.push('## PostgreSQL and voice integration','');
  for (const [key,item] of Object.entries(report.integration)) {
    lines.push(`### ${key.replaceAll('_',' ')}`,'',`Status **${item.status}**`,'');
    if (item.reason) lines.push(item.reason,'');
    if (item.metrics) lines.push(table(Object.entries(item.metrics).map(([name,value]) => [name,
      value && typeof value === 'object' && 'denominator' in value ? ratio(value) :
        typeof value === 'object' ? `\`${JSON.stringify(value)}\`` : String(value)])),'');
  }
  lines.push('## Scope','', ...report.limitations.map((item) => `- ${item}`),'');
  return lines.join('\n');
}
