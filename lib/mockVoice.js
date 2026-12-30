import { demoConversation } from './offline.js';

export function createMockVoice() {
  const listeners = new Map();
  const emit = (event, data) => listeners.get(event)?.forEach((handler) => handler(data));
  let active = false;

  return {
    on(event, handler) {
      if (!listeners.has(event)) listeners.set(event, new Set());
      listeners.get(event).add(handler);
    },
    off(event, handler) { listeners.get(event)?.delete(handler); },
    async start() {
      active = true;
      emit('call-start');
      emit('message', { type: 'conversation-update', messages: demoConversation });
    },
    async stop() {
      if (!active) return;
      active = false;
      emit('call-end');
      emit('call-end');
    },
    setMuted() {},
  };
}

// The durable pilot generates these utterances on the server after session authorization.
export function syntheticVoiceAnswer(question) {
  if (/\brag\b|retriev|embeddings/i.test(question)) return 'I used FAISS and semantic embeddings to retrieve example documents.';
  if (/incident|alert|monitor/i.test(question)) return 'I compared timestamps in the staging audit log during the incident.';
  if (/test|verif|quality/i.test(question)) return 'I wrote a regression test and repeated the original workflow.';
  return 'In a training project, I documented the steps and repeated them to check the result.';
}
