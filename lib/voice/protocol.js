import { z } from 'zod';
import { RequestError } from '../api.js';

export const voiceLimits = Object.freeze({ bodyBytes: 192_000, turns: 120, toolsPerPacket: 3, toolBytes: 1024 });
const identifier = z.string().regex(/^[A-Za-z0-9_-]{1,128}$/);
const timestamp = z.number().int().min(1_000_000_000_000).max(9_999_999_999_999);
const base = z.object({ call: z.object({ id: identifier }), timestamp: timestamp.optional() });
const transcriptText = z.string().trim().min(1).max(3000).refine((text) => !text.includes('\0'));
const permittedRole = z.enum(['assistant', 'bot', 'user']);
const artifactMessage = z.object({ role: z.string().max(40) }).passthrough();
const spokenMessage = z.object({ role: permittedRole, message: transcriptText, time: timestamp });
const toolCall = z.object({
  id: identifier, type: z.literal('function'),
  function: z.object({ name: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/), arguments: z.unknown() }),
});
export const providerPacket = z.object({
  message: z.discriminatedUnion('type', [
    base.extend({ type: z.literal('status-update'), status: z.enum(['scheduled', 'queued', 'ringing', 'in-progress', 'forwarding', 'ended']) }),
    base.extend({
      type: z.literal('transcript'), role: permittedRole, transcriptType: z.enum(['partial', 'final']),
      transcript: transcriptText, isFiltered: z.boolean().optional(),
    }),
    base.extend({
      type: z.enum(['transcript[transcriptType="final"]', "transcript[transcriptType='final']"]), role: permittedRole,
      transcriptType: z.literal('final').optional(), transcript: transcriptText, isFiltered: z.boolean().optional(),
    }),
    base.extend({
      type: z.literal('end-of-call-report'), artifact: z.object({
        messages: z.array(artifactMessage).max(240).optional(),
      }).optional(),
    }),
    base.extend({ type: z.literal('tool-calls'), toolCallList: z.array(toolCall).min(1).max(voiceLimits.toolsPerPacket) }),
  ]),
});

const toRole = (role) => role === 'bot' ? 'assistant' : role;

export function normalizeProviderPacket(input, now = Date.now) {
  const parsed = providerPacket.safeParse(input);
  const invalid = () => { throw new RequestError(400, 'Invalid voice provider event.'); };
  if (!parsed.success) invalid();
  const { message } = parsed.data;
  const call = message.call.id;
  const ms = message.timestamp ?? now();

  if (message.type === 'tool-calls') {
    const calls = message.toolCallList;
    if (new Set(calls.map(({ id }) => id)).size !== calls.length) invalid();
    return { call, calls };
  }
  if (message.type === 'status-update') {
    const kind = { 'in-progress': 'start', ended: 'end' }[message.status] ?? 'partial';
    return { call, kind, ms };
  }
  if (message.type === 'end-of-call-report') {
    const spoken = (message.artifact?.messages ?? []).filter(({ role }) => permittedRole.safeParse(role).success);
    const turns = z.array(spokenMessage).max(voiceLimits.turns).safeParse(spoken);
    if (!turns.success || turns.data.some(({ time }) => time > ms)) invalid();
    return { call, kind: 'report', ms, payload: turns.data.map(({ role, message: text, time }) => ({ role: toRole(role), text, ms: time })) };
  }
  if (message.transcriptType === 'partial' || message.isFiltered) return { call, kind: 'partial', ms };
  if (!message.timestamp) invalid();
  return { call, kind: 'turn', ms, payload: { role: toRole(message.role), text: message.transcript } };
}
