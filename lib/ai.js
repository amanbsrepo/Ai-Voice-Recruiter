import OpenAI from 'openai';
import { AIMessage } from '@langchain/core/messages';
import { RunnableLambda } from '@langchain/core/runnables';
import { MAX_CONTEXT_CHARS } from './ai/context.js';

const DEFAULT_MODEL = 'openrouter/free';
const MAX_OUTPUT_CHARS = 20_000;
export const freeLiveObservationModelId = 'z-ai/glm-5.3:free';

export class AIError extends Error {
  constructor(code, { retry = false, kind, retryDelaySeconds } = {}) {
    super('The AI service could not generate a usable response.');
    this.name = 'AIError';
    this.code = code;
    this.retry = retry;
    this.kind = kind;
    this.retryDelaySeconds = retryDelaySeconds;
  }
}

function boundedInt(value, fallback, min, max) {
  const number = Number(value);
  return Number.isInteger(number) && number >= min && number <= max ? number : fallback;
}

export function modelSettings(env = process.env) {
  const temperature = Number(env.OPENROUTER_TEMPERATURE ?? 0.2);
  return {
    model: env.OPENROUTER_MODEL?.trim() || DEFAULT_MODEL,
    timeout: boundedInt(env.OPENROUTER_TIMEOUT_MS, 8000, 1000, 10_000),
    maxTokens: boundedInt(env.OPENROUTER_MAX_TOKENS, 1400, 256, 2400),
    temperature: Number.isFinite(temperature) && temperature >= 0 && temperature <= 1 ? temperature : 0.2,
    disableReasoning: env.OPENROUTER_REASONING_ENABLED === 'false',
  };
}

export function parseJSON(text) {
  if (typeof text !== 'string' || text.length > MAX_OUTPUT_CHARS) return null;
  const trimmed = text.trim();
  const fenced = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  try {
    const output = JSON.parse(fenced ? fenced[1] : trimmed);
    return output && typeof output === 'object' && !Array.isArray(output) ? output : null;
  } catch {
    return null;
  }
}

function retryable(error) {
  return [408, 500, 502, 503, 504].includes(error?.status) ||
    ['APIConnectionError', 'APIConnectionTimeoutError'].includes(error?.name);
}

function providerUsage(value) {
  const fields = ['prompt_tokens', 'completion_tokens', 'total_tokens'];
  const reported = fields.filter((field) => Number.isSafeInteger(value?.[field]) && value[field] >= 0);
  return reported.length ? Object.fromEntries(reported.map((field) => [field, value[field]])) : undefined;
}

function unsupportedTools(error) {
  const message = typeof error?.message === 'string' ? error.message.slice(0, 2000) : '';
  return [400, 404, 422].includes(error?.status) &&
    /no endpoints found that support (?:tool|function)|(?:tools?|tool_choice|function calling).{0,90}(?:not supported|unsupported)|(?:unsupported|does not support|not support).{0,90}(?:tools?|tool_choice|function calling)/i.test(message);
}

function privateObservationFailure(error) {
  const status = error?.status;
  const message = typeof error?.message === 'string' ? error.message.slice(0, 2000) : '';
  if (status === 400 && /reasoning is mandatory/i.test(message)) return 'provider_reasoning_required';
  if (status === 404 || /no (?:allowed providers|eligible endpoints|endpoints found)/i.test(message)) {
    return 'provider_routing';
  }
  return {
    400: 'provider_request_rejected', 401: 'provider_authentication', 402: 'provider_quota',
    403: 'provider_policy', 422: 'provider_request_rejected',
  }[status] ?? 'provider_failure';
}

function rateLimitDelay(error) {
  const header = error.headers?.get?.('retry-after');
  const seconds = header && /^\d+$/.test(header)
    ? Number(header) : (Date.parse(header) - Date.now()) / 1000;
  const reported = error.error?.metadata?.retry_after_seconds;
  return Math.min(86_400, Math.max(30, Math.ceil(seconds || 0), Number.isSafeInteger(reported) ? reported : 0));
}

async function dispatchChat(messages, { provider, settings, signal, tools }) {
  const timeoutSignal = AbortSignal.timeout(settings.timeout);
  const requestSignal = signal ? AbortSignal.any([signal, timeoutSignal]) : timeoutSignal;
  const freePrivateRoute = settings.privateObservation && settings.model === freeLiveObservationModelId;
  try {
    return await provider.chat.completions.create({
      model: settings.model,
      temperature: settings.temperature,
      max_tokens: settings.maxTokens,
      messages,
      ...(freePrivateRoute ? { reasoning: { effort: 'low', exclude: true } } :
        settings.disableReasoning ? { reasoning: { enabled: false } } : {}),
      ...(settings.privateObservation ? {
        response_format: { type: 'json_object' },
        provider: { require_parameters: true, data_collection: 'deny', zdr: true, allow_fallbacks: false,
          ...(freePrivateRoute
            ? { only: ['decart/fp4'], max_price: { prompt: 0, completion: 0, request: 0 } }
            : { max_price: { prompt: 0.75, completion: 4.50, request: 0 } }) },
      } : {}),
      ...(tools?.length ? { tools, tool_choice: 'auto', provider: { require_parameters: true } } : {}),
    }, { timeout: settings.timeout, maxRetries: 0, signal: requestSignal });
  } catch (error) {
    if (signal?.aborted) throw new AIError('cancelled');
    if (tools?.length && unsupportedTools(error)) throw new AIError('tool_capability');
    if (error?.status === 429) throw new AIError('provider', {
      kind: 'provider_rate_limited', retryDelaySeconds: rateLimitDelay(error),
    });
    const timeout = timeoutSignal.aborted || error?.name === 'APIConnectionTimeoutError' || [408, 504].includes(error?.status);
    let kind = timeout ? 'provider_timeout' : 'provider_failure';
    if (!timeout && settings.privateObservation) kind = privateObservationFailure(error);
    throw new AIError('provider', { retry: timeout || retryable(error), kind });
  }
}

async function complete(messages, options) {
  const response = await dispatchChat(messages, options);
  const choice = response?.choices?.[0];
  const content = ['length', 'content_filter'].includes(choice?.finish_reason) ? '' : choice?.message?.content;
  return new AIMessage({
    content: typeof content === 'string' ? content : '',
    response_metadata: { usage: providerUsage(response?.usage) },
  });
}

export function createOpenRouterToolTransport({ client, env = process.env } = {}) {
  const model = env.OPENROUTER_TOOL_MODEL?.trim();
  if (!model || model.length > 160) throw new AIError('configuration');
  const settings = { ...modelSettings(env), model };
  let provider;
  return {
    modelId: model,
    invoke(messages, tools, signal) {
      provider ??= openRouterProvider(client, env);
      return dispatchChat(messages, { provider, settings, signal, tools });
    },
  };
}

function openRouterProvider(client, env) {
  if (client) return client;
  if (typeof window !== 'undefined' || process.env.NODE_ENV === 'test') throw new AIError('offline');
  if (!env.OPENROUTER_API_KEY) throw new AIError('configuration');
  return new OpenAI({
    apiKey: env.OPENROUTER_API_KEY,
    baseURL: 'https://openrouter.ai/api/v1',
    maxRetries: 0,
    logLevel: 'off',
  });
}

// LCEL chat transport over the existing OpenAI-compatible API.
export function createOpenRouterModel({ client, env = process.env, privateObservation = false } = {}) {
  const settings = { ...modelSettings(env), privateObservation };
  let provider;
  return RunnableLambda.from((prompt, config) => {
    provider ??= openRouterProvider(client, env);
    const roles = { system: 'system', human: 'user', ai: 'assistant' };
    const messages = prompt.toChatMessages().map((message) => ({
      role: roles[message.type], content: message.content,
    }));
    return complete(messages, { provider, settings, signal: config?.signal });
  });
}

export async function withModelRetry(run, {
  signal,
  delay = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds)),
} = {}) {
  if (signal?.aborted) throw new AIError('cancelled');
  try {
    return await run(1);
  } catch (error) {
    if (!(error instanceof AIError) || (!error.retry && error.code !== 'invalid_output')) throw error;
  }
  await delay(200);
  if (signal?.aborted) throw new AIError('cancelled');
  return run(2);
}

export function validatedJSON(value, schema, validate) {
  const result = schema.safeParse(parseJSON(value));
  if (!result.success || (validate && !validate(result.data))) throw new AIError('invalid_output');
  return result.data;
}

// Compatibility entry point. Uses the same transport, parser and retry policy as the workflow chains.
export async function askAIForJSON({ instructions, input, schema, validate }, {
  client,
  env = process.env,
  delay,
} = {}) {
  const source = JSON.stringify(input);
  if (source.length > MAX_CONTEXT_CHARS) throw new AIError('input_size');
  const provider = openRouterProvider(client, env);
  const settings = modelSettings(env);
  return withModelRetry(async (attempt) => {
    const reply = await complete([
      { role: 'system', content: instructions + (attempt === 2 ? '\nReturn a complete JSON object matching the requested output.' : '') },
      { role: 'user', content: source },
    ], { provider, settings });
    return validatedJSON(reply.content, schema, validate);
  }, { delay });
}
