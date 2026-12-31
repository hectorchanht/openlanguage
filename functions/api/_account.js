// Who is asking. The Dawn account used here is the OpenMusic account: its API sends the code, checks it and keeps
// the email. This site stores OpenMusic's session token in its own httpOnly cookie and asks OpenMusic on each call,
// so signing out there, or a deleted account, counts here at once.
import { ask, json } from './_openmusic.js';

// `__Host-`: this host only, https only. The other school door (OpenAcademy) never sees the cookie, it calls this API.
const COOKIE = '__Host-dawn-learner';
const DAYS_30 = 2_592_000;
const DOORS = ['https://openacademy.dawnstudio.app'];

export const tokenOf = (request) => request.headers.get('cookie')?.match(/(?:^|;\s*)__Host-dawn-learner=([0-9a-f]{64})(?=;|$)/)?.[1] ?? null;
export const setCookie = (token) => `${COOKIE}=${token ?? ''}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${token ? DAYS_30 : 0}`;
const bearer = (token) => ({ headers: { authorization: `Bearer ${token}` } });

/** The signed-in user { id, email } or null. OpenMusic being down throws (502): that is not "signed out". */
export async function whoami(request) {
  const token = tokenOf(request);
  if (!token) return null;
  const res = await ask('/auth/session', bearer(token));
  if (!res.ok) throw new Error(`session answered ${res.status}`);
  const { user } = await res.json();
  return typeof user?.id === 'string' && user.id ? { id: user.id, email: String(user.email ?? '') } : null;
}

export const endSession = (token) => ask('/auth/logout', { method: 'POST', ...bearer(token) });

const allowed = (request) => { const from = request.headers.get('origin'); return from === new URL(request.url).origin || DOORS.includes(from); };

/** Wraps a handler: a write must come from one of our two doors, and OpenAcademy may read the answer. */
export const forDoors = (handler) => async (ctx) => {
  const { request } = ctx, read = request.method === 'GET', ok = allowed(request);
  const res = ok || (read && !request.headers.get('origin')) ? await handler(ctx) : json({ error: 'foreign-origin' }, 403);
  res.headers.append('vary', 'Origin');
  if (ok) {
    res.headers.set('access-control-allow-origin', request.headers.get('origin'));
    res.headers.set('access-control-allow-credentials', 'true');
  }
  return res;
};

export const preflight = ({ request }) => new Response(null, { status: 204, headers: { vary: 'Origin', ...(allowed(request) ? {
  'access-control-allow-origin': request.headers.get('origin'), 'access-control-allow-credentials': 'true',
  'access-control-allow-methods': 'GET, POST, PUT, DELETE', 'access-control-allow-headers': 'content-type', 'access-control-max-age': '86400' } : {}) } });
