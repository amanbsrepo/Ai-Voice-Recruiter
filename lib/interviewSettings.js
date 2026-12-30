import { z } from 'zod';

export const experienceLevels = ['Fresher', 'Junior', 'Mid-level', 'Senior'];
export const questionDifficulties = ['Easy', 'Medium', 'Hard'];
export const interviewDifficulties = [...questionDifficulties, 'Mixed'];
const weight = z.number().int().min(0).max(100);
const mixSchema = z.object({ Easy: weight, Medium: weight, Hard: weight }).strict()
  .refine((mix) => Object.values(mix).reduce((sum, value) => sum + value, 0) === 100);
export const interviewSettingsSchema = z.object({
  experience: z.enum(experienceLevels),
  difficulty: z.enum(interviewDifficulties),
  questionCount: z.number().int().min(1).max(20),
  adaptiveFollowUps: z.boolean(),
  mix: mixSchema.optional(),
}).strict();

export const defaultInterviewSettings = {
  experience: 'Fresher', difficulty: 'Mixed', questionCount: 2,
  adaptiveFollowUps: true, mix: { Easy: 40, Medium: 40, Hard: 20 },
};

export function questionSlots(settings) {
  const { difficulty, questionCount, mix = defaultInterviewSettings.mix } = settings;
  if (difficulty !== 'Mixed') return Array(questionCount).fill(difficulty);
  const weights = questionDifficulties.map((label, index) => {
    const units = questionCount * mix[label];
    return { label, index, count: Math.floor(units / 100), remainder: units % 100 };
  });
  const spare = questionCount - weights.reduce((total, { count }) => total + count, 0);
  const extras = new Set([...weights].sort((a, b) => b.remainder - a.remainder || a.index - b.index)
    .slice(0, spare).map(({ label }) => label));
  return weights.flatMap(({ label, count }) => Array(count + Number(extras.has(label))).fill(label));
}

const responseSeconds = { Easy: 75, Medium: 110, Hard: 165 };

export function secondsNeeded(settings) {
  return 30 + questionSlots(settings).reduce((total, slot) => total + responseSeconds[slot], 0)
    + (settings.adaptiveFollowUps ? 30 * Math.min(2, settings.questionCount) : 0);
}

export function settingsIssue(duration, settings) {
  if (!settings) return null;
  if (!interviewSettingsSchema.safeParse(settings).success) {
    return 'Choose 1 to 20 questions and make sure the difficulty percentages add to 100.';
  }
  const available = Number.parseInt(duration, 10) * 60;
  if (secondsNeeded(settings) <= available) return null;
  const fitting = Array.from({ length: settings.questionCount - 1 }, (_, index) => index + 1)
    .filter((questionCount) => secondsNeeded({ ...settings, questionCount }) <= available).at(-1);
  return fitting
    ? `This configuration exceeds ${duration}. Choose at most ${fitting} questions or increase the duration.`
    : `This configuration exceeds ${duration}. Increase the duration or lower the difficulty.`;
}

export const questionKey = (text) => text.normalize('NFKC').toLowerCase().replace(/[\p{P}\p{Z}\s]+/gu, '');

export function difficultyMatches(difficulty, question) {
  const applied = /\b(?:apply|build|check|compare|implement|test|verify|use|handle|investigat\w*|walk (?:me |us )?through|steps|approach|respond|practice|carry out|measure)\b/i;
  const complex = /\b(?:architect\w*|debug\w*|optimiz\w*|reliab\w*|trade[ -]?offs?|failure modes?|mitigat\w*|under load|root cause)\b/i;
  const constraint = /\b(?:when|while|under|if|given|constraint\w*|between|versus|vs|across|trade[ -]?offs?)\b/i;
  if (difficulty === 'Hard') return complex.test(question) && constraint.test(question);
  if (difficulty === 'Medium') return applied.test(question) && !complex.test(question);
  return !complex.test(question) &&
    /\b(?:define|definition|basic|example|mean\w*|purpose|fundamental|what is|what are|what does|explain)\b/i.test(question);
}

export function questionListIssue(settings, questions) {
  if (!settings) return null;
  const keys = questions.map(({ question }) => questionKey(question));
  if (new Set(keys).size !== keys.length || keys.includes('')) return 'Each question must be distinct.';
  const slots = questionSlots(settings);
  if (questions.length !== slots.length) return 'The question list must match the requested count.';
  const mismatch = questions.findIndex(({ difficulty, question }, index) =>
    slots[index] !== difficulty || !difficultyMatches(difficulty, question));
  return mismatch < 0 ? null : `Question ${mismatch + 1} needs content consistent with its ${slots[mismatch]} slot.`;
}
