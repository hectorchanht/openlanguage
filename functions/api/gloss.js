// POST /api/gloss { text, to } → { text }   the meaning of one word or line, in the learner's language.
// OpenMusic translates and keeps every line for good, so the same line is only ever paid for once.
import { ask, door, json } from './_openmusic.js';
import { takeRate } from '../../app/vendor/rate-limit.js';

const TO = new Set(['zh-Hant', 'en']);
// OpenMusic sees all our visitors as one client, so one of them must not use up everybody's share.
const RATE = [{ seconds: 60, max: 40 }, { seconds: 86400, max: 600 }];

export const onRequestPost = door(async ({ request }) => {
  const from = request.headers.get('origin');
  if (from && from !== new URL(request.url).origin) return json({ error: 'foreign-origin' }, 403);
  const body = await request.json().catch(() => null);
  const text = typeof body?.text === 'string' ? body.text.trim() : '';
  if (!text || text.length > 200 || !TO.has(body.to)) return json({ error: 'bad-request' }, 400);
  const wait = await takeRate('gloss', request.headers.get('cf-connecting-ip'), 1, RATE, globalThis.caches?.default ?? null);
  if (wait) return json({ error: 'too-many' }, 429);
  const res = await ask('/translate', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ lines: [text], to: body.to }) });
  const out = res.ok ? await res.json() : null;
  // flags[0] false = OpenMusic could not translate and sent the original back.
  if (!out?.flags?.[0]) return json({ error: 'no-translation' }, 502);
  return json({ text: String(out.translated[0]) });
});
