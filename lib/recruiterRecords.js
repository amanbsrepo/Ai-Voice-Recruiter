import { z } from 'zod';
import { questionRequestSchema, questionSchema } from './contracts.js';

export const interviewIdSchema = z.string().uuid();
export const publicationSchema = questionRequestSchema.omit({ resume: true, resumeEvidence: true }).extend({
  interviewId: interviewIdSchema,
  questionList: z.array(questionSchema).min(1).max(20),
}).strict().refine(({ type, questionList }) => questionList.every((question) => type.includes(question.type)));

export const interviewListFields = 'interview_id,jobPosition,created_at,duration,interview_results(id)';
export const reportFields = 'interview_id,jobPosition,jobDescription,type,questionList,duration,settings,isSecondRound,originalInterviewId,created_at,interview_results(id,fullname,conversation_transcript,completed_at)';
