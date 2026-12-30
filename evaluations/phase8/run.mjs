import { mkdir, readFile, realpath, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { loadDataset, splits } from './dataset.mjs';
import { integrations } from './integration.mjs';
import { markdown, metricDefinitions, summarize } from './report.mjs';
import { counterfactualCase, nativeCase, observationCase, preparationCase } from './workflows.mjs';

const correctionFile = new URL('../phase9/corrected-expectations-v1.json', import.meta.url);
const frozenResults = new URL('./results/', import.meta.url);

export async function evaluateFixtures(split = 'all', { corrected = true } = {}) {
  if (split !== 'all' && !splits.includes(split)) throw new Error('Unknown evaluation split.');
  const { data, counts, digest } = await loadDataset();
  const overlay = corrected ? JSON.parse(await readFile(correctionFile,'utf8')) : null;
  if (overlay && overlay.frozenDatasetSha256 !== digest) throw new Error('Corrections target a different dataset.');
  const expectation = (item) => ({ ...item, ...overlay?.cases[item.id] });
  const match = (item) => split === 'all' || item.split === split;
  const cases = [];
  // Single-case timing stays sequential except for the explicit isolation probes.
  for (const item of data.preparation.filter(match)) cases.push(await preparationCase(expectation(item)));
  for (const item of data.observations.filter(match)) cases.push(await observationCase(item, { corrected }));
  for (const item of data.native.filter(match)) {
    cases.push(await nativeCase(item,data.preparation.find(({ id }) => id === item.source)));
  }
  for (const item of data.pairs.filter(match)) {
    const family = item.kind === 'preparation' ? data.preparation : data.observations;
    cases.push(await counterfactualCase(expectation(item),family.find(({ id }) => id === item.source)));
  }
  return {
    dataset:{ version:data.version, sha256:digest, splitCounts:counts }, split,
    ...(overlay ? { expectations: overlay.version, correctedCases: overlay.cases } : {}),
    providerFixture:'phase8-scripted-lcel/native-packets-v1',
    hostedModelRuns:0, judgeRuns:0, metricDefinitions,
    cases,summaries:summarize(cases),
    limitations:[
      'Deterministic provider fixtures exercise the real workflows. Scripted responses and tool choices do not measure hosted-model accuracy.',
      'Authored relevance labels and semantic judgments apply only to the frozen proposals. Exact source matching cannot establish entailment.',
      'Counterfactual cases probe the system, not applicant suitability. They do not establish population-level fairness.',
      'Latency measures localhost, local PostgreSQL, and in-process fixtures. Live voice, STT, TTS, and hosted inference were not measured.',
    ],
  };
}

async function main() {
  const { values:flags } = parseArgs({ options:{
    split:{ type:'string',default:'all' }, format:{ type:'string',default:'json' }, out:{ type:'string' },
    'historical-expectations': { type:'boolean' }, postgres:{ type:'boolean' }, voice:{ type:'boolean' },
  } });
  if (!['json','markdown'].includes(flags.format)) throw new Error('Unknown output format.');
  if (flags.split !== 'all' && (flags.postgres || flags.voice)) {
    throw new Error('Integration fixtures run as separate suites with --split all.');
  }
  const report = await evaluateFixtures(flags.split,{ corrected: !flags['historical-expectations'] });
  report.integration = integrations(flags);
  const json = JSON.stringify(report,null,2) + '\n';
  const text = markdown(report);
  if (flags.out) {
    const directory = resolve(flags.out);
    await mkdir(directory,{ recursive:true });
    if (await realpath(directory) === await realpath(frozenResults)) throw new Error('The historical results directory is frozen.');
    const prefix = report.expectations ? 'phase-9-results' : 'phase-8-comparison';
    await writeFile(resolve(directory,prefix + '.json'),json);
    await writeFile(resolve(directory,prefix + '.md'),text);
  }
  process.stdout.write(flags.format === 'markdown' ? text : json);
  if (report.cases.some(({ checks }) => Object.values(checks).some((check) => !check)) ||
    Object.values(report.integration).some(({ status }) => ['blocked','failed'].includes(status))) process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch(() => {
    // Framework or fixture exceptions can contain document text or transport details.
    console.error('Evaluation could not finish. Check the frozen manifest and local runner options.');
    process.exitCode = 1;
  });
}
