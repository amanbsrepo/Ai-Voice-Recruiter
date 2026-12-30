import { AIMessage } from '@langchain/core/messages';
import { RunnableLambda } from '@langchain/core/runnables';
import { AIError } from '../ai.js';

const ollamaModel = 'qwen3:8b';
const endpoint = 'http://127.0.0.1:11434/api/chat';
const timeoutMs = 30_000;
export const localObservationModelId = 'ollama/' + ollamaModel;

// Runs on this computer through Ollama, so the transcript is not sent to a model provider.
export function createLocalModel({ fetcher = fetch } = {}) {
  return RunnableLambda.from(async (prompt, config) => {
    const roles = { system: 'system', human: 'user', ai: 'assistant' };
    const timeout = AbortSignal.timeout(timeoutMs);
    try {
      const response = await fetcher(endpoint, {
        method: 'POST', redirect: 'error', headers: { 'Content-Type': 'application/json' },
        signal: config?.signal ? AbortSignal.any([config.signal, timeout]) : timeout,
        body: JSON.stringify({
          model: ollamaModel, stream: false, think: false, format: 'json', keep_alive: '10m',
          options: { temperature: 0.2, num_ctx: 8192, num_predict: 1000 },
          messages: prompt.toChatMessages().map((message) => ({ role: roles[message.type], content: message.content })),
        }),
      });
      if (!response.ok) throw new Error('Local model request failed.');
      const reply = await response.json();
      const content = reply.done_reason === 'length' ? '' : reply.message?.content;
      return new AIMessage(typeof content === 'string' ? content : '');
    } catch {
      if (config?.signal?.aborted) throw new AIError('cancelled');
      throw new AIError('provider', { retry: true, kind: timeout.aborted ? 'provider_timeout' : 'provider_unavailable' });
    }
  });
}
