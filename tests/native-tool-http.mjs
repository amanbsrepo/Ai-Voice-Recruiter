import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import OpenAI from 'openai';
import { createOpenRouterToolTransport } from '../lib/ai.js';
import { prepareInterview } from '../lib/agents/preparation.js';
import { questionInput } from './fixtures/phase2.mjs';
import { finish, fixtureModel, jobTool, nativeCall, offline, requestCalls, toolResults } from './fixtures/native-tools.mjs';

const packets = [];
const responses = [
  [200, requestCalls(nativeCall(jobTool, ['Q1'], 'local-http-1'))],
  [200, finish()],
  [404, { error: { message: 'No endpoints found that support tool use', code: 404 } }],
];
const server = createServer(async (request, response) => {
  try {
    assert.equal(request.method, 'POST');
    assert.equal(request.url, '/v1/chat/completions');
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    const payload = JSON.parse(Buffer.concat(chunks));
    const [status, body] = responses[packets.length];
    packets.push(payload);
    response.writeHead(status, { 'Content-Type': 'application/json' });
    response.end(JSON.stringify({ id: 'synthetic', object: 'chat.completion', ...body }));
  } catch {
    response.writeHead(500, { 'Content-Type': 'application/json' });
    response.end('{"error":{"message":"Synthetic transport assertion failed"}}');
  }
});
server.listen(0, '127.0.0.1');
await once(server, 'listening');
try {
  const baseURL = 'http://127.0.0.1:' + server.address().port + '/v1';
  const client = new OpenAI({ apiKey: 'synthetic-test-key', baseURL, maxRetries: 0, logLevel: 'off' });
  const toolTransport = createOpenRouterToolTransport({ client, env: { OPENROUTER_TOOL_MODEL: 'synthetic-http' } });
  const options = { scope: offline, model: fixtureModel, toolTransport, plannerMode: 'tools' };
  const success = await prepareInterview(questionInput, options);
  assert.equal(success.status, 'completed');
  const unsupported = await prepareInterview(questionInput, options);
  assert.equal(unsupported.failure.code, 'tool_capability');
  assert.equal(packets.length, 3);
  assert.equal(packets[0].model, 'synthetic-http');
  assert.equal(packets[0].tool_choice, 'auto');
  assert.deepEqual(packets[0].provider, { require_parameters: true });
  assert.equal(packets[0].tools[0].function.name, jobTool);
  assert.equal(packets[0].tools[0].function.parameters.additionalProperties, false);
  assert.equal(packets[1].messages.find(({ role }) => role === 'assistant').tool_calls[0].id, 'local-http-1');
  const [tool] = toolResults(packets[1]);
  assert.equal(tool.tool_call_id, 'local-http-1');
  assert.equal(JSON.parse(tool.content).items[0].quote, 'Operate a queue monitoring service');
  console.log('Real OpenAI SDK localhost transport passed native tool round-trip and provider capability failure checks.');
} finally {
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
}
