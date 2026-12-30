import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { createRequire } from 'node:module';
import { EventEmitter } from 'node:events';
import test from 'node:test';
import { createOpenRouterModel } from '../lib/ai.js';
import { buildPrompt } from '../lib/ai/prompts.js';
import { createLocalModel } from '../lib/ai/localModel.js';
import { liveCheckpointOptions } from '../lib/agents/checkpointStorage.js';
import { liveVoiceEnabled, stagingRef } from '../lib/voice/liveConfig.js';
import { createBoundWebCall, processLiveVoiceEvent, readFinishedCall, verifyLiveWebhook } from '../lib/voice/live.js';
import { createVoiceSession } from '../lib/voiceSession.js';
import { createRecoveryReadiness, freeRecoveryEndpoint } from '../lib/observationRecovery.js';

const org = '10000000-0000-4000-8000-000000000001';
const assistant = '20000000-0000-4000-8000-000000000002';
const call = '30000000-0000-4000-8000-000000000003';
const reservation = '40000000-0000-4000-8000-000000000004';
const settings = { org, assistant, key: 'fixture-key' };
const scope = { p_interview: reservation, p_session: 'fixture-session', p_org: org, p_assistant: assistant };
const identity = { id: call, type: 'webCall', orgId: org, assistantId: assistant };
const assistantPath = 'https://api.vapi.ai/assistant/' + assistant;
const savedAssistant = {
  id: assistant, orgId: org, maxDurationSeconds: 120, latestVersion: 'v3',
  artifactPlan: { recordingEnabled: false, videoRecordingEnabled: false, loggingEnabled: false,
    pcapEnabled: false, transcriptPlan: { enabled: true } },
  server: { url: 'https://callback.example.test/api/voice/vapi', credentialId: call },
};

test('the Stage 5 gate and PostgreSQL connection are restricted to the isolated staging project', () => {
  const env = { NODE_ENV: 'development', VOICE_STAGE5_LIVE: 'true',
    NEXT_PUBLIC_SUPABASE_URL: `https://${stagingRef}.supabase.co`,
    VOICE_STAGE5_DB_CA_FILE: new URL(import.meta.url),
  };
  const url = `postgresql://voice_checkpoint_runtime:fixture@db.${stagingRef}.supabase.co:5432/postgres`;
  assert.equal(liveVoiceEnabled(env), true);
  assert.equal(liveVoiceEnabled({ ...env, VOICE_PHASE5_LOCAL: 'true' }), false);
  assert.equal(liveVoiceEnabled({ ...env, NODE_ENV: 'production' }), false);
  assert.equal(liveVoiceEnabled({ ...env, NEXT_PUBLIC_SUPABASE_URL: 'https://example.test' }), false);
  assert.equal(liveCheckpointOptions({ ...env, VOICE_STAGE5_DATABASE_URL: url }).ssl.rejectUnauthorized, true);
  for (const value of [url.replace('5432','6543'), url.replace(stagingRef, 'wrong'), url + '?sslmode=no-verify',
    url.replace('voice_checkpoint_runtime', 'postgres')]) {
    assert.throws(() => liveCheckpointOptions({ ...env, VOICE_STAGE5_DATABASE_URL: value }), { code: 'configuration' });
  }
});

test('a provider timeout leaves a reservation and a duplicate never dispatches another web call', async () => {
  let reserved = false;
  let dispatches = 0;
  const store = { async liveAttempt(args) {
    assert.equal(args.p_action, 'reserve');
    if (reserved) return { status: 'conflict' };
    reserved = true;
    return { status: 'reserved', reservation, durationSeconds: 120 };
  } };
  const fetcher = async (url) => {
    if (url === assistantPath) return Response.json(savedAssistant);
    dispatches++;
    throw new Error('fixture connection terminated');
  };
  await assert.rejects(createBoundWebCall(store, scope, settings, { fetcher }), { status: 502 });
  await assert.rejects(createBoundWebCall(store, scope, settings, { fetcher }), { status: 409 });
  assert.equal(dispatches, 1);
});

test('server verifies the saved assistant and sends a restricted Vapi web token without exposing it to the browser', async () => {
  const actions = [];
  const store = { async liveAttempt(args) {
    actions.push(args.p_action);
    if (args.p_action === 'reserve') return { status: 'reserved', reservation, durationSeconds: 120 };
    assert.equal(args.p_call, call);
    assert.equal(args.p_reservation, reservation);
    return { status: 'bound' };
  } };
  const joined = 'https://voice.daily.co/fixture';
  const fetcher = async (url, options) => {
    if (url === assistantPath) {
      assert.equal(options.method, undefined);
      assert.equal(options.headers.Authorization, 'Bearer fixture-key');
      assert.equal(options.headers.Origin, undefined);
      return Response.json(savedAssistant);
    }
    assert.equal(url, 'https://api.vapi.ai/call/web');
    assert.equal(options.method, 'POST');
    assert.equal(options.redirect, 'error');
    assert.equal(options.headers.Origin, 'http://localhost:3000');
    const [header, payload, signature] = options.headers.Authorization.slice(7).split('.');
    assert.deepEqual(JSON.parse(Buffer.from(header, 'base64url')), { alg: 'HS256', typ: 'JWT' });
    assert.equal(signature, createHmac('sha256', settings.key).update(header + '.' + payload).digest('base64url'));
    const { exp, ...claims } = JSON.parse(Buffer.from(payload, 'base64url'));
    assert.ok(exp > Date.now() / 1000 && exp <= Math.floor(Date.now() / 1000) + 30);
    assert.deepEqual(claims, { orgId: org, token: { tag: 'public', restrictions: {
      allowedOrigins: ['http://localhost:3000'], allowedAssistantIds: [assistant], allowTransientAssistant: false,
    } } });
    const body = JSON.parse(options.body);
    assert.deepEqual(body, {
      assistantId: assistant,
      assistantVersion: 'v3',
      roomDeleteOnUserLeaveEnabled: true,
      assistantOverrides: { variableValues: { stage5Reservation: reservation } },
    });
    return Response.json({ ...identity, webCallUrl: joined, unrelated: 'fixture-metadata' });
  };
  assert.deepEqual(await createBoundWebCall(store, scope, settings, { fetcher }), { webCallUrl: joined });
  assert.deepEqual(actions, ['reserve', 'bind']);
  for (const invalidCall of [
    { ...identity, orgId: call, webCallUrl: joined },
    { ...identity, type: 'outboundPhoneCall', transport: { provider: 'daily' } },
  ]) {
    actions.length = 0;
    await assert.rejects(createBoundWebCall(store, scope, settings, { fetcher: async (url) =>
      Response.json(url === assistantPath ? savedAssistant : invalidCall) }), { status: 502 });
    assert.deepEqual(actions, ['reserve']);
  }
});

test('a missing callback or unsafe saved assistant blocks web room creation', async () => {
  const store = { liveAttempt: async ({ p_action }) => {
    assert.equal(p_action, 'reserve');
    return { status: 'reserved', reservation, durationSeconds: 120 };
  } };
  for (const unsafe of [
    { ...savedAssistant, orgId: call },
    { ...savedAssistant, maxDurationSeconds: 121 },
    { ...savedAssistant, artifactPlan: { ...savedAssistant.artifactPlan, videoRecordingEnabled: true } },
    { ...savedAssistant, server: undefined },
  ]) {
    const routes = [];
    await assert.rejects(createBoundWebCall(store, scope, settings, { fetcher: async (url) => {
      routes.push(url);
      return Response.json(unsafe);
    } }), { status: 503 });
    assert.deepEqual(routes, [assistantPath]);
  }
});

test('the callback verifier authenticates raw bytes and rejects malformed, stale, and future signatures', () => {
  const secret = '1'.repeat(64);
  const now = 1_800_000_000_000;
  const body = Buffer.from('{"message":{"type":"status-update"}}');
  const timestamp = String(now);
  const signature = createHmac('sha256', secret).update(timestamp + '.').update(body).digest('hex');
  const headers = new Headers({ 'x-timestamp': timestamp, 'x-signature': signature });
  assert.equal(verifyLiveWebhook(body, headers, secret, now), true);
  assert.equal(verifyLiveWebhook(Buffer.concat([body, Buffer.from(' ')]), headers, secret, now), false);
  assert.equal(verifyLiveWebhook(body, headers, secret, now + 300_001), false);
  assert.equal(verifyLiveWebhook(body, headers, secret, now - 300_001), false);
  assert.equal(verifyLiveWebhook(body, new Headers(), secret, now), false);
});

test('trusted call events discard partial and filtered evidence and persist only ordered attributable turns', async () => {
  const events = [];
  const store = {
    liveBound: async (scope) => scope.p_call === call,
    event: async (event) => { events.push(event); return { status: 'accepted' }; },
  };
  const timestamp = 1_800_000_000_000;
  const ended = { ...identity, status: 'ended', endedAt: new Date(timestamp).toISOString() };
  for (const bad of [{ ...identity, assistantId: org }, { ...identity, id: org }]) {
    await assert.rejects(processLiveVoiceEvent(store, settings, { call: bad, type: 'status-update' }), { status: 404 });
  }
  for (const extra of [{ transcriptType: 'partial' }, { transcriptType: 'final', isFiltered: true }]) {
    assert.deepEqual(await processLiveVoiceEvent(store, settings, { call: identity, type: 'transcript',
      timestamp, role: 'user', transcript: 'Filtered evidence', ...extra }), { status: 'ignored' });
  }
  assert.deepEqual(await processLiveVoiceEvent(store, settings, { call: ended, type: 'end-of-call-report', timestamp }),
    { status: 'waiting' });
  await processLiveVoiceEvent(store, settings, { call: ended, type: 'end-of-call-report', timestamp, artifact: {
    recordingUrl: 'https://example.test/fixture',
    messages: [
      { role: 'user', message: 'I compared the timestamps.', time: timestamp - 99.75 },
      { role: 'user', message: 'Filtered evidence', isFiltered: true, time: timestamp - 90 },
      { role: 'bot', message: 'Which timestamps did you compare?', time: timestamp - 200 },
      { role: 'system', message: 'Hidden fixture', time: timestamp - 300 },
    ],
  } });
  assert.deepEqual(events, [{ p_call: call, p_kind: 'report', p_ms: timestamp, p_payload: [
    { role: 'assistant', text: 'Which timestamps did you compare?', ms: timestamp - 200 },
    { role: 'user', text: 'I compared the timestamps.', ms: timestamp - 100 },
  ] }]);
  const spoken = { messages: [{ role: 'user', message: 'I compared the timestamps.', time: timestamp - 100 }] };
  assert.deepEqual(await processLiveVoiceEvent(store, settings, { call: identity, type: 'end-of-call-report',
    timestamp, artifact: spoken }), { status: 'waiting' });
  assert.equal(events.length, 1);
  await processLiveVoiceEvent(store, settings, { call: { ...identity, status: 'in-progress' }, type: 'end-of-call-report',
    timestamp, endedAt: ended.endedAt, artifact: spoken });
  assert.equal(events.length, 2);
  await assert.rejects(processLiveVoiceEvent(store, settings, { call: ended, type: 'end-of-call-report',
    timestamp, artifact: { messages: [{ role: 'user', message: 'Fixture', time: String(timestamp) }] },
  }), { status: 400 });
});

test('the observation transport pins privacy and pricing before dispatch', async () => {
  const prompt = await buildPrompt('observations', { fewShot: false }).invoke({ source: '{}' });
  const routes = [
    ['openai/gpt-5.4-mini', { max_price: { prompt: 0.75, completion: 4.50, request: 0 } }],
    ['z-ai/glm-5.3:free', { only: ['decart/fp4'], max_price: { prompt: 0, completion: 0, request: 0 } }],
  ];
  for (const [id, route] of routes) {
    const client = { chat: { completions: { async create(packet) {
      assert.equal(packet.model, id);
      assert.deepEqual(packet.reasoning, id.endsWith(':free')
        ? { effort: 'low', exclude: true }
        : { enabled: false });
      assert.deepEqual(packet.response_format, { type: 'json_object' });
      assert.deepEqual(packet.provider, { require_parameters: true, data_collection: 'deny', zdr: true,
        allow_fallbacks: false, ...route });
      return { choices: [{ finish_reason: 'stop', message: { content: '{}' } }] };
    } } } };
    const model = createOpenRouterModel({ client, privateObservation: true,
      env: { OPENROUTER_MODEL: id, OPENROUTER_REASONING_ENABLED: 'false' } });
    assert.equal((await model.invoke(prompt)).content, '{}');
  }
});

test('private observation failures retain a safe provider category without exposing the upstream message', async () => {
  const prompt = await buildPrompt('observations', { fewShot: false }).invoke({ source: '{}' });
  const cases = [
    [400, 'Reasoning is mandatory for this endpoint and cannot be disabled.', 'provider_reasoning_required'],
    [400, 'Request was rejected.', 'provider_request_rejected'],
    [400, 'No allowed providers are available.', 'provider_routing'],
    [401, 'Unauthorized.', 'provider_authentication'],
    [402, 'Credits exhausted.', 'provider_quota'],
    [403, 'Guardrail denied.', 'provider_policy'],
    [429, 'Rate limit reached.', 'provider_rate_limited'],
    [503, 'Upstream unavailable.', 'provider_failure'],
    [504, 'Gateway timed out.', 'provider_timeout'],
  ];
  for (const [status, message, kind] of cases) {
    const client = { chat: { completions: { async create() {
      throw Object.assign(new Error(message + ' Private fixture detail.'), { status });
    } } } };
    const model = createOpenRouterModel({ client, privateObservation: true,
      env: { OPENROUTER_MODEL: 'z-ai/glm-5.3:free' } });
    await assert.rejects(model.invoke(prompt), (error) => {
      assert.equal(error.kind, kind);
      assert.doesNotMatch(error.message, /Private fixture detail/);
      return true;
    });
  }
});

test('recovery preflight requires the free ZDR endpoint and coalesces rate-limited probes', async () => {
  const catalog = { data: { endpoints: [{ tag: 'decart/fp4', status: 0,
    pricing: { prompt: '0', completion: '0' }, supported_parameters: ['response_format'] }] } };
  const zdr = { data: [{ tag: 'decart/fp4', model_id: 'z-ai/glm-5.3:free', is_safety_retention: false }] };
  assert.equal(freeRecoveryEndpoint(catalog, zdr), true);
  assert.equal(freeRecoveryEndpoint(catalog, { data: [{ ...zdr.data[0], is_safety_retention: true }] }), false);
  assert.equal(freeRecoveryEndpoint({ data: { endpoints: [{ ...catalog.data.endpoints[0],
    pricing: { prompt: '0', completion: '0.000001' },
  }] } }, zdr), false);

  let clock = Date.now();
  let probes = 0;
  let catalogReads = 0;
  const client = { chat: { completions: { async create(packet) {
    probes++;
    assert.ok(packet.messages.every(({ content }) => !content.includes('candidate')));
    if (probes === 1) throw Object.assign(new Error('Rate limited.'), {
      status: 429, headers: new Headers({ 'Retry-After': '90' }),
    });
    return { choices: [{ finish_reason: 'stop', message: { content: '{"ready":true}' } }] };
  } } } };
  const model = createOpenRouterModel({ client, privateObservation: true,
    env: { OPENROUTER_MODEL: 'z-ai/glm-5.3:free' } });
  const check = createRecoveryReadiness({ now: () => clock, fetcher: async (url) => {
    catalogReads++;
    return Response.json(url.endsWith('/zdr') ? zdr : catalog);
  } });
  const [a, b] = await Promise.all([check(model), check(model)]);
  assert.deepEqual(a, b);
  assert.deepEqual(a, { status: 'provider_rate_limited', retryAt: new Date(clock + 90_000).toISOString() });
  clock += 89_999;
  assert.deepEqual(await check(model), a);
  assert.equal(probes, 1);
  assert.equal(catalogReads, 2);
  clock++;
  assert.deepEqual(await check(model), { status: 'ready' });
  assert.equal(probes, 2);
});

test('a call read right after it ends waits for the complete transcript', async () => {
  const ended = 1_800_000_000_000;
  const first = { ...identity, status: 'ended', endedAt: new Date(ended).toISOString(),
    artifact: { messages: [{ role: 'user', message: 'First answer.', time: ended - 9000 }] } };
  const full = { ...first, artifact: { messages: [...first.artifact.messages,
    { role: 'user', message: 'Last answer.', time: ended - 3000 }] } };
  const replies = [first, full];
  const waits = [];
  const options = { fetcher: async () => Response.json(replies.shift()), wait: async (ms) => { waits.push(ms); } };
  const settled = await readFinishedCall(call, settings, { ...options, now: () => ended + 2000 });
  assert.equal(settled.artifact.messages.length, 2);
  assert.deepEqual(waits, [13_000]);
  replies.push(full);
  assert.equal((await readFinishedCall(call, settings, { ...options, now: () => ended + 60_000 })).artifact.messages.length, 2);
  assert.equal(waits.length, 1);
  replies.push({ ...identity, status: 'in-progress' });
  assert.equal(await readFinishedCall(call, settings, { ...options, now: () => ended }), null);
});

test('the local observation model stays on this computer and reports safe failures', async () => {
  const prompt = await buildPrompt('observations', { fewShot: false }).invoke({ source: '{}' });
  let calls = 0;
  const model = createLocalModel({ fetcher: async (url, options) => {
    calls++;
    assert.equal(new URL(url).hostname, '127.0.0.1');
    assert.equal(JSON.parse(options.body).think, false);
    return Response.json({ message: { content: '{"ready":true}' }, done_reason: 'stop' });
  } });
  assert.equal((await model.invoke(prompt)).content, '{"ready":true}');
  const check = createRecoveryReadiness({ local: true, fetcher: () => assert.fail('No catalog request is needed.') });
  assert.deepEqual(await check(model), { status: 'ready' });
  assert.equal(calls, 2);
  const stopped = createLocalModel({ fetcher: async () => { throw new Error('Private fixture detail.'); } });
  await assert.rejects(stopped.invoke(prompt), (error) => {
    assert.equal(error.kind, 'provider_unavailable');
    assert.doesNotMatch(error.message, /Private fixture detail/);
    return true;
  });
});

test('installed Vapi SDK joins the bound room and reports confirmed microphone changes', async (t) => {
  const require = createRequire(import.meta.url);
  const Daily = require('@daily-co/daily-js');
  const { default: Vapi } = require('@vapi-ai/web');
  const transport = new EventEmitter();
  const join = { webCallUrl: 'https://voice.daily.co/fixture' };
  transport.iframe = () => null;
  transport.startRemoteParticipantsAudioLevelObserver = () => {};
  transport.destroy = async () => {};
  let audio = true;
  let requestedAudio = true;
  transport.localAudio = () => audio;
  transport.setLocalAudio = (enabled) => { requestedAudio = enabled; };
  transport.join = async (options) => assert.deepEqual(options, {
    url: join.webCallUrl, subscribeToTracksAutomatically: false,
  });
  const factory = t.mock.method(Daily, 'createCallObject', (options) => {
    assert.equal(options.videoSource, false);
    return transport;
  });
  const network = t.mock.method(globalThis, 'fetch', async () => {
    throw new Error('Browser join must not dispatch an HTTP call creation');
  });
  const states = [];
  const muted = [];
  const client = new Vapi('fixture-public-key');
  const session = createVoiceSession(client, { connect: (descriptor) =>
    client.reconnect(descriptor, { clientSideNoiseCancellationEnabled: false }),
  onState: (state) => states.push(state), onMute: (value) => muted.push(value), onComplete() {} });
  try {
    await session.start(join);
    assert.deepEqual(states, ['connecting', 'active']);
    assert.equal(factory.mock.callCount(), 1);
    assert.equal(network.mock.callCount(), 0);
    client.setMuted(true);
    assert.equal(requestedAudio, false);
    assert.equal(client.isMuted(), false);
    transport.emit('participant-updated', { participant: { local: false, audio: false } });
    assert.deepEqual(muted, []);
    audio = requestedAudio;
    transport.emit('participant-updated', { participant: { local: true, audio } });
    assert.deepEqual(muted, [true]);
    client.setMuted(false);
    audio = requestedAudio;
    transport.emit('participant-updated', { participant: { local: true, audio } });
    assert.deepEqual(muted, [true, false]);
  } finally {
    session.dispose();
    await client.stop();
  }
});
