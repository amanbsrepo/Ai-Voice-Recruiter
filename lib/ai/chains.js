import { RunnableLambda, RunnablePassthrough } from '@langchain/core/runnables';
import { groundedObservations, isOffScope, observationSummary, sharesTopic } from '../evidenceSafety.js';
import { difficultyMatches, questionKey } from '../interviewSettings.js';
import { AIError, validatedJSON, withModelRetry } from '../ai.js';
import { feedbackSchema, resumeEvidenceSchema, questionsSchema } from '../contracts.js';
import {
  excerptReference, jobContext, MAX_CONTEXT_CHARS, MAX_PROMPT_CHARS, planningContext, resumeContext, supportedResumeEvidence, transcriptContext,
} from './context.js';
import { buildPrompt, prompts } from './prompts.js';
import { interviewPlanOutput } from './workflowContracts.js';

function requiredReference(blocks, anchor) {
  const reference = excerptReference(blocks, anchor);
  if (!reference) throw new AIError('invalid_output');
  return reference;
}

function jobRequirementExcerpt(blocks, item) {
  const exact = excerptReference(blocks, item);
  if (exact) return { quote: item.quote, source: exact };

  const block = blocks.find(({ id }) => id === item.sourceId);
  if (!block) throw new AIError('invalid_output');
  const words = item.quote.split(/\s+/u).map((word) => word.replace(/[.*+?^$(){}|[\]\\]/g, '\\$&'));
  const pattern = new RegExp('(?=(' + words.join('\\s+') + '))', 'gu');
  const [match, duplicate] = block.text.matchAll(pattern);
  if (!match || duplicate || match[1].length > 300) throw new AIError('invalid_output');

  // The model may flatten a line wrap. Only retain the unique verbatim source span.
  const quote = match[1];
  return { quote, source: requiredReference(blocks, { ...item, quote }) };
}

function normalizeRequirements(output, { job }) {
  const seen = new Set();
  return {
    requirements: output.requirements.map(({ category, ...item }, index) => {
      const { quote, source } = jobRequirementExcerpt(job, item);
      const key = JSON.stringify(source);
      if (seen.has(key) || isOffScope(quote)) throw new AIError('invalid_output');
      seen.add(key);
      return { id: 'Q' + (index + 1), category, quote, source };
    }),
    unclear: output.unclear.map((item) => {
      const excerpt = jobRequirementExcerpt(job, item);
      if (seen.has(JSON.stringify(excerpt.source))) throw new AIError('invalid_output');
      return excerpt;
    }),
  };
}

function normalizeEvidence(output, { job, resume }) {
  const candidates = output.evidence.map((item) => ({
    requirement: item.job.quote,
    quote: item.resume.quote,
    source: requiredReference(resume, item.resume),
    jobSource: requiredReference(job, item.job),
  }));
  const evidence = candidates.filter((item) => supportedResumeEvidence({ resume }, item));
  const topicsToVerify = output.topicsToVerify.map((item) => {
    requiredReference(job, item);
    return item.quote;
  });
  return resumeEvidenceSchema.parse({
    summary: evidence.length
      ? `Found ${evidence.length} job-related resume excerpt${evidence.length === 1 ? '' : 's'} to verify.`
      : 'No directly supported job-related resume excerpts were identified.',
    evidence,
    topicsToVerify: [...new Set([...topicsToVerify, ...candidates.filter((item) => !evidence.includes(item))
      .map(({ requirement }) => requirement.slice(0, 180))])].slice(0, 10),
  });
}

const candidateActions = {
  lead: /\b(?:lead|led)\b/i,
  own: /\bown(?:ed)?\b/i,
  manage: /\bmanag(?:e|ed)\b/i,
  deploy: /\bdeploy(?:ed)?\b/i,
  build: /\b(?:build|built)\b/i,
};

function supportsQuestionPremise(question, quotes) {
  const action = question.match(
    /\b(?:(?:how|when|where) did you|when you) (lead|led|own|owned|manage|managed|deploy|deployed|build|built)\b/i,
  )?.[1]?.toLowerCase();
  if (!action) return true;
  const verb = { led:'lead', owned:'own', managed:'manage', deployed:'deploy', built:'build' }[action] ?? action;
  const match = candidateActions[verb];
  return quotes.some((quote) => match.test(quote) && sharesTopic(question.replace(match, ''), quote.replace(match, '')));
}

function normalizePlan(output, context) {
  const seen = new Set();
  const requirements = new Map(context.requirements.map(({ id, quote }) => [id, quote]));
  const evidence = new Map(context.evidence.map(({ id, quote }) => [id, quote]));
  if (output.interviewQuestions.length > context.maxQuestions ||
      (context.slots && output.interviewQuestions.length !== context.slots.length)) throw new AIError('invalid_output');

  for (const [index, { question, type, difficulty, requirementIds, evidenceIds }] of output.interviewQuestions.entries()) {
    const key = questionKey(question);
    if (!key || seen.has(key) || isOffScope(question) || !context.allowedTypes.includes(type) ||
        (context.slots && difficulty !== context.slots[index]) ||
        (requirements.size > 0 && requirementIds.length === 0) ||
        requirementIds.some((id) => !requirements.has(id)) ||
        evidenceIds.some((id) => !evidence.has(id)) ||
        (requirements.size > 0 && !requirementIds.some((id) => sharesTopic(question, requirements.get(id)))) ||
        !supportsQuestionPremise(question, evidenceIds.map((id) => evidence.get(id)))) {
      throw new AIError('invalid_output');
    }
    if (context.slots && !difficultyMatches(difficulty, question)) {
      throw new AIError('invalid_output', { kind: difficulty === 'Medium' ? 'medium_difficulty' : undefined });
    }
    seen.add(key);
  }
  return output;
}

export function validateInterviewPlan(text, context) {
  return normalizePlan(validatedJSON(text, interviewPlanOutput), context);
}

function normalizeObservations(output, { turns }) {
  for (const { turn, quote } of output.observations) {
    const source = turns[turn - 1];
    if (source?.role !== 'user' || quote.length < 8 || quote.includes('█') ||
        !source.text.includes(quote)) throw new AIError('invalid_output');
  }
  const observations = groundedObservations(output.observations, turns);
  return { evidenceStatus: observations.length ? 'supported' : 'insufficient', observations, followUps: [] };
}

const workflow = {
  requirements: { prepare: jobContext, project: normalizeRequirements },
  resume: { prepare: resumeContext, project: normalizeEvidence },
  interview: { prepare: planningContext, project: normalizePlan },
  observations: { prepare: transcriptContext, project: normalizeObservations },
};

function textUsage(value) {
  const fields = ['prompt_tokens', 'completion_tokens', 'total_tokens'];
  const reported = fields.filter((field) => Number.isSafeInteger(value?.[field]) && value[field] >= 0);
  return reported.length ? Object.fromEntries(reported.map((field) => [field, value[field]])) : undefined;
}

export function createWorkflowChain(task, { model, modelId, fewShot = true, delay, onDiagnostic, beforeDispatch, singleAttempt } = {}) {
  const definition = prompts[task];
  const { prepare, project } = workflow[task];
  const inputToReply = RunnableLambda.from(async ({ formatted, metrics }) => {
    const length = formatted.toChatMessages().reduce((sum, message) => sum + message.content.length, 0);
    if (length > MAX_PROMPT_CHARS) throw new AIError('input_size');
    metrics.promptChars = length;
    await beforeDispatch?.();
    metrics.dispatched = true;
    return formatted;
  }).pipe(model);
  const parseReply = RunnableLambda.from(({ reply, context, metrics }) => {
    metrics.usage = textUsage(reply?.response_metadata?.usage);
    return project(validatedJSON(reply?.content, definition.outputContract), context);
  });
  const pipeline = (options) =>
    RunnablePassthrough.assign({ formatted: buildPrompt(task, { fewShot, ...options }) })
      .pipe(RunnablePassthrough.assign({ reply: inputToReply }))
      .pipe(parseReply);
  const initial = pipeline({});
  const corrective = pipeline({ corrective: true });
  const mediumCorrective = task === 'interview' && pipeline({ corrective: true, mediumCorrective: true });

  return RunnableLambda.from(async (input, config) => {
    const context = prepare(input);
    const source = JSON.stringify(context, (key, value) => key === 'offset' ? undefined : value);
    if (source.length > MAX_CONTEXT_CHARS) throw new AIError('input_size');
    let failedMediumDifficulty = false;

    async function dispatch(attempt) {
      const started = performance.now();
      const metrics = { promptChars: 0, dispatched: false };
      let status = 'valid';
      try {
        const attemptPipeline = attempt === 1 ? initial : (failedMediumDifficulty ? mediumCorrective : corrective);
        return await attemptPipeline.invoke({ context, source, metrics }, config);
      } catch (error) {
        status = error instanceof AIError ? error.code : 'error';
        failedMediumDifficulty = Boolean(mediumCorrective) && error instanceof AIError && error.kind === 'medium_difficulty';
        throw error;
      } finally {
        onDiagnostic?.({
          promptId: definition.id, promptVersion: definition.version, modelId,
          attempt, status, contextChars: source.length, ...metrics,
          durationMs: Math.round((performance.now() - started) * 100) / 100,
        });
      }
    }
    return singleAttempt ? dispatch(singleAttempt) : withModelRetry(dispatch, { signal: config?.signal, delay });
  });
}

export function asEditableQuestions(plan) {
  return questionsSchema.parse({
    interviewQuestions: plan.interviewQuestions.map(({ type, question, difficulty, requirementIds, evidenceIds }) => ({
      type, question, ...(difficulty ? { difficulty, grounding: { requirements: requirementIds, resume: evidenceIds } } : {}),
    })),
  });
}

export function asFeedback(observations) {
  return feedbackSchema.parse({
    schemaVersion: 1,
    summary: observationSummary(observations.observations.length),
    observations: observations.observations,
    followUps: observations.followUps,
  });
}
