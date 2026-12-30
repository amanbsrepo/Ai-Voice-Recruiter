import { z } from 'zod';
import { groundedObservations, observationSummary } from './evidenceSafety.js';
import { interviewSettingsSchema, questionDifficulties } from './interviewSettings.js';

export const interviewTypes = ['Technical', 'Behavioral', 'Experience', 'Problem Solving', 'Leadership', 'Project-Based'];
export const interviewDurations = ['5 Min', '15 Min', '30 Min', '45 Min', '60 Min'];
export const MAX_FEEDBACK_CHARS = 16_000;

const text = (max, min = 1) => z.string().trim().min(min).max(max);
const type = z.enum(interviewTypes);
export const questionSchema = z.object({ question: text(350), type, difficulty: z.enum(questionDifficulties).optional() }).strict();
const editableQuestionSchema = questionSchema.extend({
  grounding: z.object({
    requirements: z.array(z.string().regex(/^Q[1-9]\d?$/)).max(3),
    resume: z.array(z.string().regex(/^E[1-9]\d?$/)).max(3),
  }).strict().optional(),
}).strict();
export const questionsSchema = z.object({
  interviewQuestions: z.array(editableQuestionSchema).min(1).max(20),
}).strict();

export const sourceRangeSchema = z.object({
  id: z.string().regex(/^[JR][1-9]\d{0,2}$/),
  start: z.number().int().min(0).max(12_000),
  end: z.number().int().min(1).max(12_000),
}).strict().refine(({ start, end }) => end > start);

export const resumeEvidenceItemSchema = z.object({
  requirement: text(300),
  quote: text(400),
  source: sourceRangeSchema,
  jobSource: sourceRangeSchema,
}).strict();

export const questionRequestSchema = z.object({
  jobPosition: text(160),
  jobDescription: text(6000, 10),
  duration: z.enum(interviewDurations),
  type: z.array(type).min(1).max(interviewTypes.length),
  settings: interviewSettingsSchema.optional(),
  resume: text(12_000, 80).optional(),
  resumeEvidence: z.array(resumeEvidenceItemSchema).max(12).optional(),
}).strict();

export const resumeRequestSchema = z.object({
  jobPosition: text(160).optional().or(z.literal('')),
  jobDescription: text(6000, 20),
  resumeText: text(12_000, 80),
}).strict();

export const resumeEvidenceSchema = z.object({
  summary: text(650),
  evidence: z.array(resumeEvidenceItemSchema).max(12),
  topicsToVerify: z.array(text(180)).max(10),
}).strict();

const turnSchema = z.object({
  role: z.enum(['assistant', 'user']),
  text: text(3000),
}).strict();

export const transcriptTurnsSchema = z.array(turnSchema).max(120).refine((turns) =>
  turns.reduce((sum, turn) => sum + turn.text.length, 0) <= MAX_FEEDBACK_CHARS);

export const feedbackRequestSchema = z.object({ turns: transcriptTurnsSchema }).strict()
  .refine(({ turns }) => turns.some(({ role }) => role === 'user'), {
    path: ['turns'], message: 'Expected bounded candidate dialogue.',
  });

export const feedbackSchema = z.object({
  schemaVersion: z.literal(1),
  summary: text(600),
  observations: z.array(z.object({
    observation: text(350),
    quote: text(350),
    turn: z.number().int().min(1).max(120),
  }).strict()).max(12),
  followUps: z.array(text(230)).max(6),
}).strict();

export const offlineEmailSchema = z.object({
  to: z.string().email().max(254).refine((email) => email.endsWith('@example.test')),
  subject: text(180),
  body: text(3000),
}).strict();

export function validateObservations(value, turns) {
  const parsed = feedbackSchema.safeParse(value);
  if (!parsed.success) return null;
  const input = parsed.data.observations;
  if (!input.every(({ turn, quote }) => turns[turn - 1]?.role === 'user' && turns[turn - 1].text.includes(quote))) return null;
  const observations = groundedObservations(input, turns);
  return { schemaVersion: 1, summary: observationSummary(observations.length), observations, followUps: [] };
}
