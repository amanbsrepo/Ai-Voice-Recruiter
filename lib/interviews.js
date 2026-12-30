import { isOffScope, observationLabel, observationSummary } from './evidenceSafety.js';

const TTL_MS = 30 * 24 * 60 * 60 * 1000;

export function parseInterviewTypes(value) {
  if (typeof value === 'string') {
    try {
      value = JSON.parse(value);
    } catch {
      value = [value];
    }
  }
  return [value].flat().filter((item) => typeof item === 'string' && item.trim()).map((item) => item.trim());
}

export function parseQuestionList(value) {
  if (typeof value === 'string') {
    try {
      value = JSON.parse(value);
    } catch {
      return [];
    }
  }
  const questions = Array.isArray(value) ? value : value?.interviewQuestions;
  if (!Array.isArray(questions)) return [];
  return questions.slice(0, 20).flatMap((item) => {
    const question = item?.question ?? item?.Interviewquestion;
    if (typeof question !== 'string' || !question.trim()) return [];
    return [{ question: question.trim().slice(0, 350), type: item.type, difficulty: item.difficulty }];
  });
}

export function candidateInterview(row, now = Date.now()) {
  const created = Date.parse(row.created_at);
  if (!Number.isFinite(created) || now >= created + TTL_MS) return null;
  return {
    interview_id: row.interview_id,
    jobPosition: row.jobPosition,
    duration: row.duration,
    ...(row.settings?.adaptiveFollowUps === false ? { adaptiveFollowUps: false } : {}),
    questionList: parseQuestionList(row.questionList).map(({ question }) => ({ question })),
  };
}

export function displayFeedback(payload) {
  if (payload?.schemaVersion === 1) {
    const observations = Array.isArray(payload.observations) ? payload.observations.flatMap((item) =>
      typeof item?.quote === 'string' && Number.isInteger(item?.turn) && !isOffScope(item.quote)
        ? [{ observation: observationLabel, quote: item.quote, turn: item.turn }] : []
    ) : [];
    return { summary: observationSummary(observations.length), observations, followUps: [] };
  }

  return {
    summary: payload ? 'This legacy report has no verified candidate excerpts.' : '',
    observations: [],
    followUps: [],
  };
}

export function completedDate(candidate) {
  return candidate?.completed_at || candidate?.created_at || null;
}
