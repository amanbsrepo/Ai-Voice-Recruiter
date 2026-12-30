import { z } from 'zod';
import { AIError } from '../ai.js';

export const toolLimits = Object.freeze({
  modelDispatches: 4,
  rounds: 2,
  calls: 3,
  callsPerRound: 2,
  timeoutMs: 250,
  argumentBytes: 2048,
  resultBytes: 4096,
  historyBytes: 48_000,
});

const categories = ['technical', 'behavioral', 'other'];

function defineTool(name, description, prefix, fields, collection) {
  const pattern = '^' + prefix + '[1-9][0-9]?$';
  const id = z.string().regex(new RegExp(pattern));
  const ids = z.array(id).min(1).max(3).refine((values) => new Set(values).size === values.length);
  return {
    collection,
    arguments: z.object({ ids }).strict(),
    result: z.array(z.object({ id, ...fields }).strict()).min(1).max(3),
    definition: {
      type: 'function',
      function: {
        name,
        description,
        parameters: {
          type: 'object',
          properties: { ids: { type: 'array', items: { type: 'string', pattern }, minItems: 1, maxItems: 3, uniqueItems: true } },
          required: ['ids'],
          additionalProperties: false,
        },
      },
    },
  };
}

const registry = new Map([
  ['get_job_requirements', defineTool(
    'get_job_requirements', 'Read exact verified job excerpts for up to three supplied Q IDs.', 'Q',
    { category: z.enum(categories), quote: z.string().min(8).max(300) }, 'requirements',
  )],
  ['get_resume_evidence', defineTool(
    'get_resume_evidence', 'Read exact checked self-reported resume excerpts for up to three supplied E IDs.', 'E',
    { requirement: z.string().min(8).max(300), quote: z.string().min(8).max(400) }, 'evidence',
  )],
]);

function boundedRead(read, records, signal) {
  if (signal.aborted) throw new AIError('cancelled');
  const deadline = new AbortController();
  const combined = AbortSignal.any([signal, deadline.signal]);
  const started = performance.now();
  let abort;
  const interrupted = new Promise((_, reject) => {
    abort = () => reject(new AIError(deadline.signal.aborted ? 'tool_timeout' : 'cancelled'));
    combined.addEventListener('abort', abort, { once: true });
  });
  const timer = setTimeout(() => deadline.abort(), toolLimits.timeoutMs);
  return Promise.race([Promise.resolve().then(() => read(records, combined)), interrupted]).finally(() => {
    clearTimeout(timer);
    combined.removeEventListener('abort', abort);
    if (signal.aborted) throw new AIError('cancelled');
    if (performance.now() - started >= toolLimits.timeoutMs) throw new AIError('tool_timeout');
  });
}

function parseArguments(raw, schema) {
  try {
    return schema.safeParse(JSON.parse(raw));
  } catch {
    return { success: false };
  }
}

export function createPlannerTools(context, run, read = (records) => records) {
  if (typeof window !== 'undefined' || !['offline', 'recruiter'].includes(run.scope.kind)) {
    throw new AIError('configuration');
  }
  const available = new Map([...registry].flatMap(([name, tool]) => {
    const records = context[tool.collection].map((record) => [record.id, Object.freeze({ ...record })]);
    return records.length ? [[name, { ...tool, records: new Map(records) }]] : [];
  }));
  const evidenceIds = new Set();
  let used = 0;

  return {
    definitions: [...available.values()].map(({ definition }) => definition),
    evidenceIds,
    remaining: () => toolLimits.calls - used,
    async execute(call) {
      if (run.signal.aborted) throw new AIError('cancelled');
      if (used >= toolLimits.calls) throw new AIError('tool_budget');
      const alias = 'call-' + ++used;
      const started = performance.now();
      const { name, arguments: raw } = call.function;
      const tool = available.get(name);
      let executed = false;
      let error = null;
      function fail(code) {
        error = code;
        return { ok: false, error: { code } };
      }

      try {
        if (!registry.has(name)) return fail('unknown_tool');
        if (!tool) return fail('scope_denied');
        const parsed = parseArguments(raw, tool.arguments);
        if (!parsed.success) return fail('invalid_arguments');
        const records = parsed.data.ids.map((id) => tool.records.get(id));
        if (records.some((record) => !record)) return fail('scope_denied');
        executed = true;
        let output;
        try {
          output = await boundedRead(read, Object.freeze(records), run.signal);
        } catch (failure) {
          if (run.signal.aborted || failure?.code === 'tool_timeout') {
            error = run.signal.aborted ? 'cancelled' : 'tool_timeout';
            throw new AIError(error);
          }
          return fail('execution_failed');
        }
        const validated = tool.result.safeParse(output);
        if (!validated.success || JSON.stringify(validated.data) !== JSON.stringify(records)) {
          return fail('invalid_result');
        }
        const envelope = { ok: true, items: validated.data };
        if (Buffer.byteLength(JSON.stringify(envelope)) > toolLimits.resultBytes) return fail('result_size');
        if (name === 'get_resume_evidence') for (const { id } of validated.data) evidenceIds.add(id);
        return envelope;
      } finally {
        run.recordTool({
          tool: registry.has(name) ? name : 'unknown', call: alias, executed, error,
          outcome: error ? 'rejected' : 'valid',
          durationMs: Math.round((performance.now() - started) * 100) / 100,
          remaining: toolLimits.calls - used,
        });
      }
    },
  };
}
