import { z } from 'zod';
import { feedbackSchema, questionSchema } from '../contracts.js';

const excerpt = (max) => z.string().trim().min(8).max(max);
const jobAnchor = z.object({
  sourceId: z.string().regex(/^J[1-9]\d{0,2}$/),
  quote: excerpt(300),
}).strict();

export const jobRequirementsOutput = z.object({
  requirements: z.array(jobAnchor.extend({
    category: z.enum(['technical', 'behavioral', 'other']),
  })).max(12),
  unclear: z.array(jobAnchor).max(6),
}).strict();

export const resumeEvidenceOutput = z.object({
  evidence: z.array(z.object({
    job: jobAnchor,
    resume: z.object({
      sourceId: z.string().regex(/^R[1-9]\d{0,2}$/),
      quote: excerpt(400),
    }).strict(),
  }).strict()).max(12),
  topicsToVerify: z.array(jobAnchor).max(8),
}).strict();

export const interviewPlanOutput = z.object({
  interviewQuestions: z.array(questionSchema.extend({
    requirementIds: z.array(z.string().regex(/^Q[1-9]\d?$/)).max(3),
    evidenceIds: z.array(z.string().regex(/^E[1-9]\d?$/)).max(3),
  })).min(1).max(20),
}).strict();

export const observationOutput = feedbackSchema.omit({ schemaVersion: true, summary: true }).extend({
  evidenceStatus: z.enum(['supported', 'insufficient']),
}).strict().refine(({ evidenceStatus, observations }) =>
  evidenceStatus === 'supported' ? observations.length > 0 : observations.length === 0);
