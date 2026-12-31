// The learner's one record, for both school doors. GET → { owner, rev, record }
// PUT { owner, base, record } → { rev }, or 409 { owner, rev, record } when another device wrote first, or when this
// browser has changed account since it read (`owner` is not the cookie's): merge that copy and send again.
import { door, json } from './_openmusic.js';
import { forDoors, preflight, whoami } from './_account.js';
import { emptyRecord, parseRecord } from '../../app/core.js';

const MAX_BYTES = 1_900_000; // D1 keeps at most 2 MB in a row: several thousand lines

const ownerOf = (user) => `openmusic:${user.id}`;
async function load(db, owner) {
  const row = await db.prepare('SELECT record, rev FROM learners WHERE owner = ?').bind(owner).first();
  return { owner, rev: row?.rev ?? 0, record: row ? JSON.parse(row.record) : emptyRecord() };
}

export const onRequestOptions = preflight;

export const onRequestGet = forDoors(door(async ({ request, env }) => {
  const user = await whoami(request);
  return user ? json(await load(env.LEARNERS, ownerOf(user))) : json({ error: 'signed-out' }, 401);
}));

export const onRequestPut = forDoors(door(async ({ request, env }) => {
  const user = await whoami(request);
  if (!user) return json({ error: 'signed-out' }, 401);
  const text = await request.text();
  if (new TextEncoder().encode(text).length > MAX_BYTES) return json({ error: 'too-large' }, 413);
  let body = null;
  try { body = JSON.parse(text); } catch { /* refused below */ }
  if (!Number.isInteger(body?.base) || body.base < 0 || body.record?.v !== 1) return json({ error: 'bad-request' }, 400);
  const owner = ownerOf(user);
  if (body.owner !== owner) return json(await load(env.LEARNERS, owner), 409);
  const record = JSON.stringify(parseRecord(JSON.stringify(body.record)));
  const write = body.base === 0
    ? env.LEARNERS.prepare('INSERT INTO learners (owner, record, rev, updated_at) VALUES (?1, ?2, 1, ?3) ON CONFLICT (owner) DO NOTHING').bind(owner, record, Date.now())
    : env.LEARNERS.prepare('UPDATE learners SET record = ?2, rev = rev + 1, updated_at = ?3 WHERE owner = ?1 AND rev = ?4').bind(owner, record, Date.now(), body.base);
  const { meta } = await write.run();
  return meta.changes ? json({ rev: body.base + 1 }) : json(await load(env.LEARNERS, owner), 409);
}));
