import { createClient } from '@supabase/supabase-js';
import { demoRequest, offlineMode } from './offline.js';

const safeHeaders = { 'Cache-Control': 'no-store' };

export class RequestError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function apiJSON(value, status = 200) {
  return Response.json(value, { status, headers: safeHeaders });
}

export function apiError(error, fallback = 'The request could not be completed.') {
  if (error instanceof RequestError) return apiJSON({ error: error.message }, error.status);
  if (error?.name === 'AIError' && error.code === 'tool_capability') {
    return apiJSON({ error: 'The configured interview planner could not use the required model tools.' }, 503);
  }
  const status = error?.name === 'AIError'
    ? ({
      configuration: 503, invalid_input: 400, invalid_context: 400, input_size: 413,
      provider_timeout: 504, deadline: 504, tool_timeout: 504, provider_rate_limited: 429,
    }[error.code] ?? 502)
    : 500;
  return apiJSON({ error: fallback }, status);
}

export function createPublicDatabase(token) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) throw new RequestError(503, 'Supabase is not configured.');
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    ...(token ? { global: { headers: { Authorization: `Bearer ${token}` } } } : {}),
  });
}

export const recruiterCookie = 'recruiter_session';

// An empty list lets any confirmed account sign in.
export function approvedRecruiter(email, list = process.env.RECRUITER_EMAILS) {
  const approved = (list ?? '').split(',').map((item) => item.trim().toLowerCase()).filter(Boolean);
  return !approved.length || approved.includes(email.toLowerCase());
}

export async function verifiedRecruiter(token) {
  if (!token || !/^[^\s]{1,8192}$/.test(token)) throw new RequestError(401, 'Sign in to continue.');
  const db = createPublicDatabase(token);
  const { data, error } = await db.auth.getUser(token);
  const user = data?.user;
  if (error || !user?.id || !user.email || !user.email_confirmed_at || user.is_anonymous) {
    throw new RequestError(401, 'Sign in with a confirmed account to continue.');
  }
  if (!approvedRecruiter(user.email)) {
    throw new RequestError(403, 'This site is limited to approved accounts. Try the demo, or run your own copy.');
  }
  return { db, user, token };
}

export async function requireRecruiterSession(request) {
  if (offlineMode) return;
  const match = request.headers.get('authorization')?.match(/^Bearer ([^\s]{1,8192})$/i);
  return verifiedRecruiter(match?.[1]);
}

// Only for routes that never read or write stored data.
export async function demoOrRecruiter(request) {
  return demoRequest(request) ? { demo: true } : requireRecruiterSession(request);
}

export async function readBody(request, maxBytes) {
  const declaredSize = request.headers.get('content-length');
  if (declaredSize && Number(declaredSize) > maxBytes) {
    throw new RequestError(413, 'Request is too large.');
  }
  if (!request.body) throw new RequestError(400, 'Request body is required.');

  const reader = request.body.getReader();
  const chunks = [];
  let length = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > maxBytes) {
        void reader.cancel().catch(() => {});
        throw new RequestError(413, 'Request is too large.');
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const bytes = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

export async function readJSON(request, schema, maxBytes = 64_000) {
  const bytes = await readBody(request, maxBytes);
  let data;
  try {
    data = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    throw new RequestError(400, 'Expected valid JSON.');
  }

  const result = schema.safeParse(data);
  if (!result.success) throw new RequestError(400, 'The submitted fields are invalid or exceed their limits.');
  return result.data;
}
