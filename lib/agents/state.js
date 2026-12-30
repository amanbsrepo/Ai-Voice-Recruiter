import { Annotation } from '@langchain/langgraph';
import { z } from 'zod';
import { interviewSettingsSchema } from '../interviewSettings.js';
import {
  interviewTypes, interviewDurations, resumeEvidenceItemSchema, resumeEvidenceSchema, sourceRangeSchema,
} from '../contracts.js';
import { interviewPlanOutput, observationOutput } from '../ai/workflowContracts.js';

export const scopeSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('recruiter'), recruiterId: z.string().uuid() }).strict(),
  z.object({ kind: z.literal('offline') }).strict(),
]);

export const failureCodes = [
  'invalid_input', 'invalid_context', 'input_size', 'invalid_output', 'configuration',
  'provider_timeout', 'provider_failure', 'provider_rate_limited', 'deadline', 'cancelled', 'dispatch_budget',
  'step_budget', 'invalid_transition', 'worker_error',
  'tool_protocol', 'tool_capability', 'tool_budget', 'tool_timeout',
];
export const failureSchema = z.object({
  code: z.enum(failureCodes),
  at: z.enum(['initialize', 'supervisor', 'job', 'resume', 'plan', 'feedback', 'verify', 'handoff', 'finish', 'graph']),
}).strict();

const provenance = (maxDispatches) => z.object({
  promptId: z.string().max(80),
  promptVersion: z.string().max(20),
  modelId: z.string().max(160),
  dispatches: z.number().int().min(0).max(maxDispatches),
  validation: z.enum(['valid', 'invalid', 'unavailable']),
}).strict();

const result = (value, maxDispatches = 2) => z.discriminatedUnion('status', [
  z.object({ status: z.literal('completed'), value, provenance: provenance(maxDispatches) }).strict(),
  z.object({ status: z.literal('failed'), failure: failureSchema, provenance: provenance(maxDispatches) }).strict(),
]).nullable();

export const requirementsSchema = z.object({
  requirements: z.array(z.object({
    id: z.string().regex(/^Q[1-9]\d?$/), category: z.enum(['technical', 'behavioral', 'other']),
    quote: z.string().min(8).max(300), source: sourceRangeSchema,
  }).strict()).max(12),
  unclear: z.array(z.object({
    quote: z.string().min(8).max(300), source: sourceRangeSchema,
  }).strict()).max(6),
}).strict();

export const budgetSchema = z.object({
  maxSteps: z.number().int().min(1).max(10),
  maxDispatches: z.number().int().min(0).max(6),
  deadlineMs: z.number().int().min(1).max(45_000),
}).strict();

const core = z.object({
  runId: z.string().uuid(),
  scope: scopeSchema,
  budget: budgetSchema,
  status: z.enum(['running', 'completed', 'insufficient_evidence', 'failed']),
  failure: failureSchema.nullable(),
  dispatchCount: z.number().int().min(0).max(6),
  steps: z.number().int().min(0).max(10),
}).strict();

export const preparationStateSchema = core.extend({
  workflow: z.enum(['preparation', 'resume_review']),
  route: z.enum(['pending', 'jd_only', 'new_resume', 'reviewed_resume', 'resume_review']),
  settings: z.object({
    duration: z.enum(interviewDurations),
    configuration: interviewSettingsSchema.optional(),
    types: z.array(z.enum(interviewTypes)).min(1).max(interviewTypes.length),
  }).strict().nullable(),
  reviewed: z.array(resumeEvidenceItemSchema).max(12).nullable(),
  jobResult: result(requirementsSchema),
  resumeResult: result(resumeEvidenceSchema),
  planResult: result(interviewPlanOutput, 4),
}).strict();

export const observationStateSchema = core.extend({
  scope: z.object({ kind: z.literal('offline') }).strict(),
  workflow: z.literal('observation'),
  route: z.enum(['pending', 'candidate_turns', 'insufficient_input']),
  turnRefs: z.array(z.object({
    turn: z.number().int().min(1).max(120), role: z.enum(['assistant', 'user']),
  }).strict()).max(120),
  draft: result(observationOutput),
}).strict();

// Each state field is a last-value channel. Parallel workers own separate result fields.
export function channels(schema) {
  return Annotation.Root(Object.fromEntries(Object.keys(schema.shape).map((key) => [key, Annotation()])));
}
