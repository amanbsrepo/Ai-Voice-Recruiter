import { apiError, apiJSON, RequestError, readJSON, requireRecruiterSession } from '@/lib/api';
import { AIError, createOpenRouterToolTransport } from '@/lib/ai';
import { prepareInterview } from '@/lib/agents/preparation.js';
import { plannerModeFromEnvironment } from '@/lib/agents/toolPlanner';
import { questionRequestSchema } from '@/lib/contracts';
import { settingsIssue } from '@/lib/interviewSettings';
import { localPreparationEnabled } from '@/lib/localPreparation';
import { offlineMode } from '@/lib/offline';

export const runtime = 'nodejs';

const generationErrors = {
  provider_failure: [502, 'The AI provider could not generate questions. Please try again.'],
  provider_rate_limited: [429, 'The AI provider reached its request limit. Please wait and try again.'],
  provider_timeout: [504, 'The AI provider timed out while generating questions. Please try again.'],
  deadline: [504, 'Interview question generation timed out. Please try again.'],
  invalid_output: [502, 'The generated interview content could not be validated. Please try again.'],
};

export async function POST(request) {
  try {
    const session = await requireRecruiterSession(request);
    const scope = offlineMode ? { kind: 'offline' } : { kind: 'recruiter', recruiterId: session.user.id };
    const input = await readJSON(request, questionRequestSchema, 96_000);
    const issue = settingsIssue(input.duration, input.settings);
    if (issue) throw new RequestError(400, issue);
    const localFixture = localPreparationEnabled();
    const plannerMode = plannerModeFromEnvironment(offlineMode || localFixture);
    const toolTransport = plannerMode === 'tools' && !offlineMode && !localFixture ? createOpenRouterToolTransport() : undefined;
    const result = await prepareInterview(input, { scope, localFixture, signal: request.signal, plannerMode, toolTransport });
    if (result.status === 'completed') return apiJSON(result.value);

    const { runId: requestId, route, dispatchCount } = result.diagnostics;
    const { code, at: stage } = result.failure;
    console.warn('interview_generation_failed', { requestId, code, stage, route, dispatchCount,
      jobDescriptionChars: input.jobDescription.length, jobDescriptionLines: input.jobDescription.split('\n').length });
    const details = generationErrors[code];
    if (!details) throw new AIError(code);
    const [status, error] = details;
    return apiJSON({ error, code, requestId }, status);
  } catch (error) {
    return apiError(error, 'Could not generate interview questions. Please try again.');
  }
}
