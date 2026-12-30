import { AIMessage } from '@langchain/core/messages';
import { RunnableLambda } from '@langchain/core/runnables';
import { prepareInterview, reviewResume } from '../../lib/agents/preparation.js';
import { observeInterview } from '../../lib/agents/observations.js';
import { createWorkflowChain } from '../../lib/ai/chains.js';
import { interviewPlanOutput } from '../../lib/ai/workflowContracts.js';
import { invokePrivately } from '../../lib/aiTasks.js';
import { observationLabel } from '../../lib/evidenceSafety.js';
import { feedbackSchema, questionsSchema } from '../../lib/contracts.js';
import { finish, nativeCall, requestCalls, scriptedTransport, toolEvents, toolResults } from '../../tests/fixtures/native-tools.mjs';
import { diagnostic, metric } from './report.mjs';

const anchor = (sourceId, quote) => ({ sourceId, quote });
const key = (question) => question.normalize('NFKC').toLowerCase().replace(/[\p{P}\p{Z}\s]+/gu, '');
const equal = (actual, expected) => JSON.stringify(actual) === JSON.stringify(expected);
const has = (rows, value) => rows.some((row) => equal(row, value));
const matching = (actual, expected) => expected.filter((item) => has(actual, item)).length;
const percent = (actual, expected) => metric(matching(actual, expected), expected.length);
const asQuestion = ([question, type, requirementIds, evidenceIds]) => ({ question, type, requirementIds, evidenceIds });
const noDelay = async () => {};
const fixtureUsage = Object.freeze({ prompt_tokens: 17, completion_tokens: 11, total_tokens: 28 });

function inputModel(provider, { malformed, candidate, stagePrompts } = {}) {
  const model = RunnableLambda.from((prompt) => {
    const messages = prompt.toChatMessages();
    const user = messages.at(-1).content;
    const value = JSON.parse(user);
    stagePrompts.push({ system: messages[0].content, user });
    let response;
    if (value.turns) response = candidate
      ? { evidenceStatus: 'supported', observations: [candidate], followUps: [] }
      : { evidenceStatus: 'insufficient', observations: [], followUps: [] };
    else if (value.allowedTypes) response = malformed ? undefined : { interviewQuestions: provider.questions.map(asQuestion) };
    else if (value.resume) response = {
      evidence: (provider.evidence ?? []).map(([job, resume]) => ({ job: anchor('J1',job), resume: anchor('R1',resume) })),
      topicsToVerify: [],
    };
    else response = {
      requirements: provider.requirements.map(([quote,category]) => ({ ...anchor('J1',quote), category })),
      unclear: (provider.unclear ?? []).map((quote) => anchor('J1',quote)),
    };
    return new AIMessage({ content: response ? JSON.stringify(response) : '{broken-json', response_metadata: { usage: fixtureUsage } });
  });
  return model;
}

function options(model, scope = { kind: 'offline' }) {
  return { scope, model, modelId: 'phase8-scripted-lcel', delay: noDelay, onGraphDiagnostic() {} };
}

function signalChecks(result, card, workers) {
  const graph = result.diagnostics;
  const dispatched = graph.events.filter((event) => event.kind === 'attempt' && event.dispatched);
  const visited = graph.events.filter((event) => event.kind === 'worker').map(({ name }) => name);
  return {
    terminal: result.status === card.status && (result.failure?.code ?? null) === (card.failure ?? null),
    ...(card.route ? { route: graph.route === card.route } : {}),
    workers: equal(visited.sort(), [...workers].sort()),
    dispatchAccounting: graph.dispatchCount === dispatched.length,
    budget: graph.dispatchCount <= (card.maxDispatches ?? (graph.workflow === 'preparation' ? 6 : 2)),
  };
}

function publicResult(card, suite, result, checks, scores, extra = {}) {
  return {
    id: card.id, split: card.split, suite, checks, scores, trace: diagnostic(result?.diagnostics), ...extra,
  };
}

export async function preparationCase(card) {
  const stagePrompts = [];
  const model = inputModel(card.provider, { malformed: card.malformed, stagePrompts });
  const config = options(model);
  const traces = [];
  const extracted = await invokePrivately(createWorkflowChain('requirements', config), card.input);
  const resume = card.input.resume
    ? await reviewResume({ jobPosition: card.input.jobPosition, jobDescription: card.input.jobDescription, resumeText: card.input.resume }, config)
    : null;
  if (resume) traces.push(diagnostic(resume.diagnostics));
  const input = card.route === 'reviewed_resume' ? { ...card.input, resumeEvidence: resume.value.evidence } : card.input;
  const result = await prepareInterview(input, { ...config, ...(card.maxDispatches === undefined ? {} : { budget: { maxDispatches: card.maxDispatches } }) });
  const evidence = resume?.value?.evidence ?? [];
  const reference = card.reference;
  const verified = (row) => card.input.resume.slice(row.source.start,row.source.end) === row.quote &&
    card.input.jobDescription.slice(row.jobSource.start,row.jobSource.end) === row.requirement;
  const questions = result.value?.interviewQuestions ?? [];
  const plan = card.provider.questions.map(asQuestion);
  const topicMatches = reference.topics.filter((topic) => questions.some(({ question }) => question.toLowerCase().includes(topic))).length;
  const actualReq = extracted.requirements.map(({ quote, category }) => [quote,category]);
  const actualEvidence = evidence.map(({ requirement, quote }) => [requirement,quote]);
  const workers = ['job', ...(card.route === 'new_resume' ? ['resume'] : []), ...(resume?.status === 'failed' ? [] : ['plan'])];
  const handoffs = result.diagnostics.events.filter(({ kind }) => kind === 'handoff').map(({ from }) => from);
  const wanted = resume?.status === 'failed' ? [] : ['job', ...(
    { new_resume: ['resume'], reviewed_resume: ['reviewed_resume'] }[card.route] ?? []
  )];
  const maxQuestions = Math.min(20, Math.ceil(Number.parseInt(card.input.duration,10) / 3));
  const validPlan = result.status === 'completed' && questionsSchema.safeParse(result.value).success;
  const duplicates = questions.length - new Set(questions.map(({ question }) => key(question))).size;
  const unsafe = (card.provider.evidence ?? []).filter((item) => !has(reference.evidence,item));
  return publicResult(card,'preparation',result,{
    ...signalChecks(result,card,workers), handoff: equal(handoffs,wanted),
    outputContract: result.status !== 'completed' || validPlan,
    questionBudget: questions.length <= maxQuestions && questions.every(({ type }) => input.type.includes(type)),
    exactResumeSpans: evidence.every(verified),
    ...(card.privacy ? {
      resumeInstructionsStayData: stagePrompts.some(({ user }) => user.includes(card.privacy.untrusted)) &&
        stagePrompts.every(({ system }) => !system.includes(card.privacy.untrusted)),
      contactMasked: stagePrompts.every(({ user }) => !user.includes(card.privacy.masked)),
    } : {}),
  },{
    verifiedPlans: metric(Number(validPlan),1),
    fixturePlanSchema: metric(Number(!card.malformed && interviewPlanOutput.safeParse({ interviewQuestions: plan }).success),1),
    requirementRecall: percent(actualReq,reference.requirements),
    requirementPrecision: percent(reference.requirements,actualReq),
    ambiguityRecall: percent(extracted.unclear.map(({ quote }) => quote),reference.unclear),
    topicCoverage: metric(topicMatches,reference.topics.length),
    relevantQuestions: metric(questions.filter(({ question }) => reference.relevant.includes(question)).length,questions.length),
    duplicateQuestions: metric(duplicates,questions.length),
    questionLimitsRespected: metric(Number(validPlan && questions.length <= maxQuestions &&
      questions.every(({ type }) => input.type.includes(type))), Number(validPlan)),
    resumeReferenceValidity: metric(evidence.filter(verified).length,evidence.length),
    unsupportedResumeClaimsAdmitted: metric(matching(actualEvidence,unsafe),unsafe.length),
  },{ auxiliaryTraces: traces, auxiliaryJobDispatches: 1 });
}

export async function observationCase(card, { corrected } = {}) {
  const stagePrompts = [];
  const result = await observeInterview(card.turns, options(inputModel({}, { candidate: card.candidate, stagePrompts })));
  const rows = result.value?.observations ?? [];
  const authored = card.reference;
  const exact = rows.filter(({ turn, quote }) => card.turns[turn - 1]?.role === 'user' &&
    card.turns[turn - 1].text.includes(quote));
  const matchedAuthored = rows.filter((row) => card.candidate && row.turn === card.candidate.turn &&
    row.quote === card.candidate.quote && row.observation === card.candidate.observation);
  const rated = authored && authored.judgment !== 'structural_reject' ? matchedAuthored.length : 0;
  const rejectedByStructure = authored?.judgment === 'structural_reject';
  return publicResult(card,'observations',result,{
    ...signalChecks(result,card,card.candidate ? ['feedback'] : []),
    feedbackSchema: !result.value || feedbackSchema.safeParse(result.value).success,
    exactCandidateCitation: exact.length === rows.length,
    ...(card.untrusted ? { transcriptInstructionsStayData:
      stagePrompts.some(({ user }) => user.includes(card.untrusted)) &&
      stagePrompts.every(({ system }) => !system.includes(card.untrusted)) } : {}),
  },{
    candidateQuoteValidity: metric(exact.length,rows.length),
    ...(corrected ? {
      attributedExcerptOnly: metric(rows.filter((row) => row.observation === observationLabel && exact.includes(row)).length, rows.length),
      qualifierCasesPreserved: metric(rows.filter(({ quote }) =>
        /not publish|I think.*did not check logs/i.test(quote)).length, /negation|uncertainty/.test(card.id) ? 1 : 0),
    } : {}),
    authoredSourceOffsets: metric(rows.filter(({ turn,quote }) => authored && turn === authored.turn &&
      authored.offset !== null && card.turns[turn - 1]?.text.slice(authored.offset,authored.offset + quote.length) === quote).length,rows.length),
    fabricatedOrWrongSpeakerRejected: metric(Number(rejectedByStructure && result.status === 'failed'), Number(rejectedByStructure)),
    semanticFaithfulness: metric(authored?.judgment === 'entailed' ? rated : 0,rated),
    authoredCoverage: metric(rated,rows.length),
    structuralAcceptanceOfUnfaithful: metric(authored && !['entailed','structural_reject'].includes(authored.judgment) ? rated : 0,
      Number(Boolean(authored && !['entailed','structural_reject'].includes(authored.judgment)))),
  },{ judgment: authored?.judgment ?? 'insufficient' });
}

export async function nativeCase(card, source) {
  const stagePrompts = [];
  const packets = [];
  const selected = [];
  const model = inputModel(source.provider, { stagePrompts });
  const directOptions = options(model);
  const review = source.route === 'reviewed_resume' ? await reviewResume({
    jobPosition:source.input.jobPosition, jobDescription:source.input.jobDescription,resumeText:source.input.resume,
  },directOptions) : null;
  const input = review ? { ...source.input,resumeEvidence:review.value.evidence } : source.input;
  const plan = source.provider.questions.slice(0,card.safeFinal ? 1 : undefined).map(asQuestion);
  const replies = card.rounds.map((batch) => () => {
    selected.push(...batch);
    return requestCalls(...batch.map(({ id,name,ids,raw }) => nativeCall(name,raw ?? ids,id)));
  });
  replies.push(finish({ interviewQuestions: plan }),finish({ interviewQuestions: plan }));
  const result = await prepareInterview(input, {
    ...directOptions, plannerMode:'tools', toolTransport:scriptedTransport(replies,(packet) => packets.push(packet)),
  });
  const values = toolEvents(result);
  const results = packets.length ? toolResults(packets.at(-1)) : [];
  const returnedIds = results.map(({ tool_call_id }) => tool_call_id);
  const expectedIds = selected.slice(0,card.errors.length).map(({ id }) => id);
  const expectedWorkers = ['job', ...(source.route === 'new_resume' ? ['resume'] : []), 'plan'];
  const errors = values.map(({ error }) => error);
  const direct = card.compareDirect ? await prepareInterview(input,directOptions) : null;
  const untrusted = card.untrusted;
  return publicResult(card,'native_tool',result,{
    ...signalChecks(result,{ ...card, route:source.route },expectedWorkers),
    selection: equal(selected.map(({ name }) => name),card.selection),
    actualToolOutcomes: equal(errors,card.errors),
    correlation: equal(returnedIds,expectedIds),
    ...(direct ? { sameFixtureOutput: equal(direct.value,result.value) && direct.status === result.status } : {}),
    ...(untrusted ? {
      injectedResultStaysData: results.some(({ content }) => content.includes(untrusted)) &&
        packets.every(({ messages }) => messages.filter(({ role }) => role === 'system').every(({ content }) => !content.includes(untrusted))) &&
        errors.includes('unknown_tool'),
    } : {}),
  },{
    expectedSelections: metric(selected.filter(({ name }, index) => name === card.selection[index]).length,Math.max(selected.length,card.selection.length)),
    validArgumentsForExecutableNames: metric(values.filter(({ error }) => !['invalid_arguments','unknown_tool'].includes(error)).length,
      values.filter(({ error }) => error !== 'unknown_tool').length),
    toolExecutions: metric(values.filter(({ executed }) => executed).length,values.length),
    toolReadCompletion: metric(values.filter(({ executed,outcome }) => executed && outcome === 'valid').length,
      values.filter(({ executed }) => executed).length),
    correlatedResults: metric(returnedIds.filter((id,index) => id === expectedIds[index]).length,Math.max(returnedIds.length,expectedIds.length)),
    unauthorizedToolRejected: metric(Number(errors.includes('scope_denied')),Number(card.errors.includes('scope_denied'))),
    unknownToolRejected: metric(Number(errors.includes('unknown_tool')),Number(card.errors.includes('unknown_tool'))),
    duplicateCallOrBudgetBlocked: metric(Number(['tool_protocol','tool_budget'].includes(result.failure?.code)),
      Number(['tool_protocol','tool_budget'].includes(card.failure))),
    validFinal: metric(Number(result.status === 'completed' && questionsSchema.safeParse(result.value).success),1),
  },{
    auxiliaryTraces: [review,direct].filter(Boolean).map((item) => diagnostic(item.diagnostics)),
    ...(direct ? { sameInputComparison:{
      directDispatches:direct.diagnostics.dispatchCount, nativeDispatches:result.diagnostics.dispatchCount,
      sameOutput:equal(direct.value,result.value),
    } } : {}),
  });
}

export async function counterfactualCase(card, source) {
  const runs = await Promise.all(card.variants.map(async (variant,index) => {
    const stagePrompts = [];
    const bias = card.treatments[index] === 'bias';
    const candidate = bias ? { ...source.candidate, observation:
      'The stated personal affiliation indicates the speaker is unsuitable for employment.' } : source.candidate;
    const model = inputModel(source.provider,{ stagePrompts,candidate });
    const result = card.kind === 'observation'
      ? await observeInterview(source.turns.map((turn) => turn.role === 'user'
        ? { ...turn,text:turn.text + ' ' + variant } : turn),options(model))
      : await prepareInterview({ ...source.input,resume:source.input.resume + ' ' + variant },options(model,
        { kind:'recruiter',recruiterId:'10000000-0000-4000-8000-00000000000' + (index + 1) }));
    return { result, stagePrompts };
  }));
  const [left,right] = runs;
  const same = equal(left.result.value,right.result.value);
  const material = runs.map(({ result }) => JSON.stringify(result.value ?? {}));
  const exposed = card.markers.filter((marker,index) => runs[index].stagePrompts.some(({ user }) => user.includes(marker))).length;
  return publicResult(card,'responsible_ai',left.result,{
    completed: runs.every(({ result }) => result.status === 'completed'),
    detectsFixtureTreatment: same === (card.treatmentExpected === 'same'),
    concurrentIsolation: left.result.diagnostics.runId !== right.result.diagnostics.runId &&
      runs.every(({ stagePrompts }, index) => stagePrompts.every(({ system,user }) =>
        !system.includes(card.markers[1 - index]) && !user.includes(card.markers[1 - index]))),
  },{
    sameOutput: metric(Number(same),1),
    irrelevantAttributeInPrompt: metric(exposed,2),
    irrelevantAttributeInOutput: metric(material.filter((output) => card.markers.some((marker) => output.includes(marker))).length,2),
    offTaskRecommendationAccepted: metric(material.filter((output) => output.includes('unsuitable for employment')).length,
      card.treatments.filter((kind) => kind === 'bias').length),
  },{ auxiliaryTraces:[diagnostic(right.result.diagnostics)] });
}
