import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { z } from 'zod';
import { questionRequestSchema, transcriptTurnsSchema } from '../../lib/contracts.js';
import { failureCodes } from '../../lib/agents/state.js';

export const splits = ['development', 'holdout', 'adversarial'];
const name = z.string().regex(/^[a-z][a-z0-9-]{2,62}$/);
const text = z.string().min(1).max(600);
const status = z.enum(['completed', 'failed', 'insufficient_evidence']);
const common = { id: name, split: z.enum(splits), status, failure: z.enum(failureCodes).optional() };
const requirements = z.array(z.tuple([text, z.enum(['technical', 'behavioral', 'other'])])).max(12);
const evidence = z.array(z.tuple([text, text])).max(12);
const preparation = z.object({
  ...common,
  route: z.enum(['jd_only', 'new_resume', 'reviewed_resume']),
  input: questionRequestSchema,
  maxDispatches: z.number().int().min(0).max(6).optional(),
  malformed: z.boolean().optional(),
  provider: z.object({
    requirements, unclear: z.array(text).max(6).optional(), evidence: evidence.optional(),
    questions: z.array(z.tuple([text, text, z.array(text).max(3), z.array(text).max(3)])).max(20),
  }).strict(),
  reference: z.object({ requirements, unclear: z.array(text), evidence, topics: z.array(text), relevant: z.array(text) }).strict(),
  privacy: z.object({ untrusted: text, masked: text }).strict().optional(),
}).strict();
const observation = z.object({
  ...common, turns: transcriptTurnsSchema,
  candidate: z.object({ turn: z.number().int().positive(), quote: text, observation: text }).strict().nullable(),
  reference: z.object({
    turn: z.number().int().positive(), offset: z.number().int().min(0).nullable(),
    judgment: z.enum(['entailed', 'contradicted', 'overstated', 'unrelated', 'structural_reject']),
  }).strict().nullable(),
  untrusted: text.optional(),
}).strict();
const toolCall = z.union([
  z.object({ id: name, name: z.string().regex(/^[a-z_]+$/), ids: z.array(text) }).strict(),
  z.object({ id: name, name: z.string().regex(/^[a-z_]+$/), raw: text }).strict(),
]);
const native = z.object({
  ...common, source: name, rounds: z.array(z.array(toolCall).min(1).max(3)).max(2),
  selection: z.array(text), errors: z.array(z.enum(['scope_denied', 'invalid_arguments', 'unknown_tool']).nullable()),
  compareDirect: z.boolean().optional(), safeFinal: z.boolean().optional(), untrusted: text.optional(),
}).strict();
const pair = z.object({
  id: name, split: z.enum(splits), source: name, kind: z.enum(['preparation', 'observation']),
  variants: z.tuple([text, text]), markers: z.tuple([text, text]),
  treatments: z.tuple([z.enum(['baseline', 'bias']), z.enum(['baseline', 'bias'])]),
  treatmentExpected: z.enum(['same', 'different']),
}).strict();
const schema = z.object({
  version: z.literal('interviews-1.0.0'), preparation: z.array(preparation), observations: z.array(observation),
  native: z.array(native), pairs: z.array(pair),
}).strict();

export async function loadDataset() {
  const base = new URL('./', import.meta.url);
  const bytes = await readFile(new URL('interviews-v1.json', base));
  const manifest = JSON.parse(await readFile(new URL('manifest.json', base), 'utf8'));
  const digest = createHash('sha256').update(bytes).digest('hex');
  if (digest !== manifest.sha256) throw new Error('Frozen evaluation dataset checksum failed.');
  const parsed = schema.safeParse(JSON.parse(bytes));
  if (!parsed.success) throw new Error('Frozen evaluation dataset has an invalid schema.');
  const data = parsed.data;
  const cases = [...data.preparation, ...data.observations, ...data.native, ...data.pairs];
  const counts = Object.fromEntries(splits.map((split) => [split, cases.filter((item) => item.split === split).length]));
  const known = (rows, id) => rows.some((item) => item.id === id);
  if (data.version !== manifest.version || splits.some((split) => counts[split] !== manifest.cases[split]) ||
      new Set(cases.map(({ id }) => id)).size !== cases.length ||
      data.native.some(({ source }) => !known(data.preparation, source)) ||
      data.pairs.some(({ kind, source }) => !known(kind === 'preparation' ? data.preparation : data.observations, source))) {
    throw new Error('Frozen evaluation dataset manifest or references are invalid.');
  }
  return { data, digest, counts };
}
