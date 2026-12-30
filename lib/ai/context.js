import { minimizeSource, supportsResume } from '../evidenceSafety.js';
import { questionSlots } from '../interviewSettings.js';

export const MAX_CONTEXT_CHARS = 27_000;
export const MAX_RESUME_CONTEXT_CHARS = 6400;
export const MAX_PROMPT_CHARS = 33_000;
const BLOCK_CHARS = 480;

function blocks(text, prefix) {
  const result = [];
  const minimized = minimizeSource(text);
  for (let start = 0; start < text.length;) {
    let end = Math.min(text.length, start + BLOCK_CHARS);
    if (end < text.length) {
      const newline = text.lastIndexOf('\n', end - 1);
      const space = text.lastIndexOf(' ', end - 1);
      if (newline > start + BLOCK_CHARS / 2) end = newline + 1;
      else if (space > start + BLOCK_CHARS / 2) end = space + 1;
      else if (/[\uD800-\uDBFF]/.test(text[end - 1])) end--;
    }
    const part = text.slice(start, end);
    const trimmed = part.trim();
    if (trimmed) result.push({ id: prefix + (result.length + 1), offset: start + part.indexOf(trimmed), text: minimized.slice(start + part.indexOf(trimmed), start + part.indexOf(trimmed) + trimmed.length) });
    start = end;
  }
  return result;
}

export function jobContext(input) {
  return { jobPosition: minimizeSource(input.jobPosition ?? ''), job: blocks(input.jobDescription ?? '', 'J') };
}

export function resumeContext(input) {
  const job = jobContext(input);
  const words = (value) => value.toLowerCase().match(/[\p{L}\p{N}+#.]{3,}/gu) ?? [];
  const relevant = new Set(words(job.jobPosition + ' ' + job.job.map(({ text }) => text).join(' ')));
  const ranked = blocks(input.resumeText ?? '', 'R').map((block) => ({
    block, score: new Set(words(block.text).filter((word) => relevant.has(word))).size,
  })).sort((a, b) => b.score - a.score || a.block.offset - b.block.offset);

  const resume = [];
  let remaining = MAX_RESUME_CONTEXT_CHARS;
  for (const { block } of ranked) {
    if (block.text.length > remaining) continue;
    resume.push(block);
    remaining -= block.text.length;
  }
  return { ...job, resume: resume.sort((a, b) => a.offset - b.offset) };
}

export function excerptReference(blocks, { sourceId, quote }) {
  const block = blocks.find(({ id }) => id === sourceId);
  if (!block || quote.includes('█')) return null;
  const position = block.text.indexOf(quote);
  if (position < 0) return null;
  const start = block.offset + position;
  return { id: block.id, start, end: start + quote.length };
}

export function verifiedEvidence(context, { requirement, quote, jobSource, source }) {
  const job = excerptReference(context.job, { sourceId: jobSource.id, quote: requirement });
  const resume = excerptReference(context.resume, { sourceId: source.id, quote });
  return job?.start === jobSource.start && job?.end === jobSource.end &&
    resume?.start === source.start && resume?.end === source.end;
}

export function supportedResumeEvidence(context, { requirement, quote, source }) {
  const block = context.resume.find(({ id }) => id === source.id);
  return Boolean(block && supportsResume(requirement, block.text, quote));
}

export function planningContext({ requirements, unclear, resumeEvidence, type, duration, jobPosition, settings }) {
  return {
    jobPosition: minimizeSource(jobPosition),
    duration,
    allowedTypes: type,
    maxQuestions: settings?.questionCount ?? Math.min(20, Math.ceil(Number.parseInt(duration, 10) / 3)),
    ...(settings ? { experience: settings.experience, slots: questionSlots(settings) } : {}),
    requirements: requirements.map(({ id, category, quote }) => ({ id, category, quote })),
    unclear: unclear.map(({ quote }) => quote),
    evidence: resumeEvidence.slice(0, 8).map(({ requirement, quote }, index) => ({
      id: 'E' + (index + 1), requirement, quote,
    })),
  };
}

export function transcriptContext(turns) {
  return { turns: turns.map(({ role, text }, index) => ({ role, text: role === 'user' ? minimizeSource(text) : '', turn: index + 1 })) };
}
