// The Dawn account door. GET → { user: { id, email } | null }
// POST { email } → OpenMusic emails a 6-digit code; POST { email, code } → signs in; DELETE → signs out.
import { ask, door, json } from './_openmusic.js';
import { endSession, forDoors, preflight, setCookie, tokenOf, whoami } from './_account.js';
import { takeRate } from '../../app/vendor/rate-limit.js';

// OpenMusic counts all our visitors as one client (10 codes, 50 guesses in 10 minutes): one visitor must not use them up.
const CODES = [{ seconds: 600, max: 3 }, { seconds: 86400, max: 10 }];
const GUESSES = [{ seconds: 600, max: 10 }];
const REFUSED = { 400: ['bad-request', 400], 401: ['bad-code', 401], 429: ['too-many', 429] };

const withCookie = (res, token) => { res.headers.set('set-cookie', setCookie(token)); return res; };

export const onRequestOptions = preflight;

export const onRequestGet = forDoors(door(async ({ request }) => {
  const user = await whoami(request), token = tokenOf(request);
  const res = json({ user });
  return token ? withCookie(res, user && token) : res; // a used device stays signed in; a dead session is cleared
}));

export const onRequestPost = forDoors(door(async ({ request }) => {
  const body = await request.json().catch(() => null);
  const email = typeof body?.email === 'string' ? body.email.trim() : '', code = body?.code;
  if (!email || email.length > 254 || (code !== undefined && !/^\d{6}$/.test(code))) return json({ error: 'bad-request' }, 400);
  const wait = await takeRate(code ? 'guess' : 'code', request.headers.get('cf-connecting-ip'), 1, code ? GUESSES : CODES, globalThis.caches?.default ?? null);
  if (wait) return json({ error: 'too-many' }, 429);
  const res = await ask(code ? '/auth/verify-code' : '/auth/magic-link', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(code ? { email, code } : { email }) });
  if (REFUSED[res.status]) return json({ error: REFUSED[res.status][0] }, REFUSED[res.status][1]);
  if (!res.ok) throw new Error(`sign-in answered ${res.status}`);
  if (!code) return json({ sent: true });
  const { user, token } = await res.json();
  if (!/^[0-9a-f]{64}$/.test(token ?? '') || !user?.id) throw new Error('sign-in answered no session');
  return withCookie(json({ user: { id: user.id, email: String(user.email ?? '') } }), token);
}));

export const onRequestDelete = forDoors(door(async ({ request }) => {
  const token = tokenOf(request);
  if (token) await endSession(token).catch((e) => console.error('openmusic logout:', e?.message)); // this browser is signed out either way
  return withCookie(json({ user: null }), null);
}));
