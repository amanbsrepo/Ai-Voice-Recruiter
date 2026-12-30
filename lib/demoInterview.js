import { MAX_FEEDBACK_CHARS } from './contracts.js';

// Leaves room for every question and answer within the transcript limit.
export function answerLimit(questionCount) {
  return Math.min(1000, Math.floor(MAX_FEEDBACK_CHARS / questionCount) - 350);
}

// The report quotes whole sentences of up to 350 characters, so an answer needs at least one.
export function answerProblem(answer) {
  const text = answer.trim();
  if (text.length < 8) return 'Write a little more, or skip this question.';
  if (text.length > 350 && !text.split(/[.!?\n]+/).some((part) => part.trim().length >= 8 && part.trim().length <= 340)) {
    return 'Break this answer into shorter sentences so the report can quote it.';
  }
  return '';
}

export function interviewTurns(questions, answers) {
  return questions.flatMap(({ question }, index) => {
    const answer = answers[index]?.trim();
    return answer ? [{ role: 'assistant', text: question }, { role: 'user', text: answer }] : [];
  });
}

// Browsers return speech without punctuation. Each pause ends a sentence.
export function appendSpeech(answer, spoken, limit) {
  const heard = spoken.trim();
  if (!heard) return answer;
  const sentence = heard[0].toUpperCase() + heard.slice(1) + (/[.!?]$/.test(heard) ? '' : '.');
  return (answer.trim() ? answer.trimEnd() + ' ' : '').concat(sentence).slice(0, limit);
}
