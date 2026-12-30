import { createServer } from 'node:http';
import { Readable } from 'node:stream';
import { readBody } from '../lib/api.js';
import { voiceLimits } from '../lib/voice/protocol.js';

const path = '/api/voice/vapi';
const upstream = 'http://localhost:3000' + path;

const server = createServer({ headersTimeout: 5000, requestTimeout: 8000 }, async (request, response) => {
  if (request.url !== path) return response.writeHead(404).end();
  if (request.method !== 'POST') return response.writeHead(405, { Allow: 'POST' }).end();

  const type = request.headers['content-type'];
  const signature = request.headers['x-signature'];
  const timestamp = request.headers['x-timestamp'];
  if (type?.split(';')[0].trim() !== 'application/json') return response.writeHead(415).end();
  if (!/^[a-f0-9]{64}$/.test(signature ?? '') || !/^\d{13}$/.test(timestamp ?? '')) {
    return response.writeHead(401).end();
  }

  let body;
  try {
    const headers = new Headers(request.headers);
    body = await readBody({ headers, body: Readable.toWeb(request) }, voiceLimits.bodyBytes);
  } catch (error) {
    return response.writeHead(error.status === 413 ? 413 : 400).end();
  }

  try {
    const result = await fetch(upstream, {
      method: 'POST', body, redirect: 'error', signal: AbortSignal.timeout(5000),
      headers: { 'content-type': type, 'x-signature': signature, 'x-timestamp': timestamp },
    });
    if (!result.headers.get('content-type')?.startsWith('application/json')) {
      return response.writeHead(502).end();
    }
    const output = Buffer.from(await result.arrayBuffer());
    response.writeHead(result.status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }).end(output);
  } catch {
    response.writeHead(502).end();
  }
});

server.listen(3105, '127.0.0.1', () => console.log('Stage 5 callback bridge listening on 127.0.0.1:3105'));
