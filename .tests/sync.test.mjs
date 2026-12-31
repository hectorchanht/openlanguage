// One learner on several devices: the merge rule, the account and learner API, and the client that joins them.
// Real SQL (node:sqlite running migrations/), a stubbed OpenMusic. Offline, no install.
import { afterEach, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import * as core from '../app/core.js';
import { LearnerSync } from '../app/sync.js';
import * as account from '../functions/api/account.js';
import * as learner from '../functions/api/learner.js';
import { resetRates } from '../app/vendor/rate-limit.js';

const SITE = 'https://openlanguage.dawnstudio.app', ACADEMY = 'https://openacademy.dawnstudio.app';
const T0 = Date.UTC(2027, 0, 1), HOUR = 3_600_000;
const NEED = 3;
const meet = (r, id, now = T0) => core.meet(r, id, { text: id }, now);
const recall = (r, id, now) => { for (let i = 0; i < NEED; i++) r = core.attempt(r, id, true, NEED, now).record; return r; };

// ---- the merge rule
test('merge: order and repetition do not matter, and nothing is dropped', () => {
  const base = meet(meet(core.emptyRecord(), 'a'), 'b');
  const phone = core.pin(recall(base, 'a', T0 + HOUR), '空', 'くう', T0 + 1);
  const laptop = core.pin(recall(meet(base, 'c'), 'b', T0 + 2 * HOUR), '空', 'そら', T0 + 2);
  const third = core.addTime(core.attempt(base, 'a', false, NEED, T0 + 3 * HOUR).record, 'b', 9000);
  const same = (x, y) => assert.equal(core.canonical(x), core.canonical(y));
  const M = core.mergeRecords, all = M(M(phone, laptop), third);
  same(M(phone, laptop), M(laptop, phone));
  same(all, M(phone, M(laptop, third)));
  same(all, M(third, M(laptop, phone)));
  same(M(all, all), all);
  same(M(all, phone), all);
  assert.deepEqual(Object.keys(all.items).sort(), ['a', 'b', 'c']);
  assert.equal(all.pins['空'], 'そら', 'the last choice wins');
  assert.equal(all.items.b.ms, 9000);
});

test('merge: the last attempt decides, so an old copy cannot bring a forgotten line back as recalled', () => {
  const known = recall(meet(core.emptyRecord(), 'a'), 'a', T0);
  const forgot = core.forget(known, 'a', T0 + 90 * 24 * HOUR);
  const both = core.mergeRecords(known, forgot);
  assert.equal(both.items.a.wins, 0);
  assert.equal(+both.items.a.card.due, +forgot.items.a.card.due);
  const two = core.attempt(core.attempt(meet(core.emptyRecord(), 'b'), 'b', true, NEED, T0).record, 'b', true, NEED, T0).record;
  const missed = core.attempt(two, 'b', false, NEED, T0 + 1).record;
  assert.equal(core.mergeRecords(two, missed).items.b.streak, 0, 'a miss after two passes stays a miss');
});

test('merge: a record written before merging existed still merges', () => {
  const old = JSON.parse(JSON.stringify(core.pin(recall(meet(core.emptyRecord(), 'a'), 'a', T0), '空', 'くう', T0)));
  delete old.pinAt; delete old.items.a.at;
  const r = core.parseRecord(JSON.stringify(old));
  assert.equal(r.items.a.at, T0, 'the last review stands in for the missing time');
  assert.equal(core.mergeRecords(r, core.pin(core.emptyRecord(), '空', 'そら', T0)).pins['空'], 'そら');
});

// ---- the API, against real SQL
const token = (n) => String(n).repeat(64);
let db, env, mail, sessions, down, realFetch, realError;
beforeEach(() => {
  resetRates();
  db = new DatabaseSync(':memory:');
  for (const f of fs.readdirSync(new URL('../migrations/', import.meta.url)).sort()) db.exec(fs.readFileSync(new URL(`../migrations/${f}`, import.meta.url), 'utf8'));
  const prepare = (sql) => { let args = []; const s = { bind: (...a) => { args = a; return s; }, first: async () => db.prepare(sql).get(...args) ?? null, run: async () => ({ meta: { changes: Number(db.prepare(sql).run(...args).changes) } }) }; return s; };
  env = { LEARNERS: { prepare } };
  mail = []; sessions = new Map(); down = false;
  realFetch = globalThis.fetch; realError = console.error; console.error = () => {};
  globalThis.fetch = openMusic;
});
afterEach(() => { globalThis.fetch = realFetch; console.error = realError; db.close(); });

/** OpenMusic's account API, as its routes answer (src/routes/api/auth/). */
async function openMusic(url, init = {}) {
  if (down) return new Response('x', { status: 500 });
  const path = new URL(url).pathname, body = init.body && JSON.parse(init.body), bearer = new Headers(init.headers).get('authorization')?.slice(7);
  if (path === '/api/auth/session') return Response.json({ user: sessions.get(bearer) ?? null });
  if (path === '/api/auth/logout') { sessions.delete(bearer); return Response.json({ ok: true }); }
  if (path === '/api/auth/magic-link') { if (!body.email.includes('@')) return Response.json({ ok: false }, { status: 400 }); mail.push(body.email); return Response.json({ ok: true }); }
  if (path === '/api/auth/verify-code') {
    if (body.code !== '123456') return Response.json({ ok: false, err: 'invalid-code' }, { status: 401 });
    const user = { id: 'u-' + body.email[0], email: body.email }, t = token(sessions.size + 1);
    sessions.set(t, user);
    return Response.json({ user, token: t });
  }
  throw new Error('not an OpenMusic path: ' + path);
}

const API = { '/api/account': account, '/api/learner': learner };
const hit = (path, { method = 'GET', body, cookie, origin = method === 'GET' ? null : SITE, ip } = {}) => {
  const headers = { ...(cookie && { cookie }), ...(origin && { origin }), ...(ip && { 'cf-connecting-ip': ip }) };
  const name = 'onRequest' + method[0] + method.slice(1).toLowerCase();
  return API[path][name]({ request: new Request(SITE + path, { method, headers, body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body) }), env });
};
const signedIn = (n, id) => { sessions.set(token(n), { id, email: `${id}@example.com` }); return `x=1; __Host-dawn-learner=${token(n)}`; };

test('account: a code signs in; the session token is only ever in an httpOnly cookie', async () => {
  assert.deepEqual(await (await hit('/api/account', { method: 'POST', body: { email: ' a@example.com ' } })).json(), { sent: true });
  assert.deepEqual(mail, ['a@example.com']);
  assert.equal((await hit('/api/account', { method: 'POST', body: { email: 'a@example.com', code: '000000' } })).status, 401);
  const res = await hit('/api/account', { method: 'POST', body: { email: 'a@example.com', code: '123456' } }), text = await res.text();
  assert.deepEqual(JSON.parse(text), { user: { id: 'u-a', email: 'a@example.com' } });
  assert.doesNotMatch(text, new RegExp(token(1)));
  assert.match(res.headers.get('set-cookie'), new RegExp(`^__Host-dawn-learner=${token(1)}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=2592000$`));
});

test('account: a dead session is cleared, OpenMusic being down is not a sign-out', async () => {
  const cookie = signedIn(7, 'u');
  assert.equal((await (await hit('/api/account', { cookie })).json()).user.id, 'u');
  down = true;
  const res = await hit('/api/account', { cookie });
  assert.equal(res.status, 502); assert.equal(res.headers.get('set-cookie'), null);
  down = false; sessions.clear();
  assert.match((await hit('/api/account', { cookie })).headers.get('set-cookie'), /=; .*Max-Age=0$/);
  const out = await hit('/api/account', { method: 'DELETE', cookie: signedIn(8, 'u') });
  assert.match(out.headers.get('set-cookie'), /Max-Age=0$/); assert.equal(sessions.size, 0, 'the session is ended at OpenMusic too');
});

test('account: one visitor gets 3 codes and 10 guesses in 10 minutes, the next visitor is not affected', async () => {
  const send = (ip, extra) => hit('/api/account', { method: 'POST', ip, body: { email: 'a@example.com', ...extra } }).then((r) => r.status);
  assert.deepEqual([await send('1'), await send('1'), await send('1'), await send('1'), await send('2')], [200, 200, 200, 429, 200]);
  for (let i = 0; i < 10; i++) assert.equal(await send('1', { code: '000000' }), 401);
  assert.equal(await send('1', { code: '123456' }), 429);
});

test('doors: only our two sites may write or read across sites', async () => {
  const cookie = signedIn(1, 'u'), put = { method: 'PUT', cookie, body: { owner: 'openmusic:u', base: 0, record: core.emptyRecord() } };
  for (const origin of ['https://evil.dawnstudio.app', 'https://openacademy.dawnstudio.app.evil.example', 'null']) {
    assert.equal((await hit('/api/learner', { ...put, origin })).status, 403, origin);
    const read = await hit('/api/learner', { cookie, origin });
    assert.deepEqual([read.status, read.headers.get('access-control-allow-origin')], [403, null], origin);
    assert.equal((await hit('/api/learner', { method: 'OPTIONS', origin })).headers.get('access-control-allow-origin'), null);
  }
  assert.equal((await hit('/api/learner', { ...put, origin: false })).status, 403, 'a write with no origin');
  const ok = await hit('/api/learner', { ...put, origin: ACADEMY });
  assert.deepEqual([ok.status, ok.headers.get('access-control-allow-origin'), ok.headers.get('access-control-allow-credentials')], [200, ACADEMY, 'true']);
});

test('learner: signed out is 401; a write names the rev it read, or gets the newer copy back', async () => {
  assert.equal((await hit('/api/learner')).status, 401);
  const cookie = signedIn(1, 'u'), put = async (base, record) => { const r = await hit('/api/learner', { method: 'PUT', cookie, body: { owner: 'openmusic:u', base, record } }); return [r.status, await r.json()]; };
  assert.deepEqual(await (await hit('/api/learner', { cookie })).json(), { owner: 'openmusic:u', rev: 0, record: core.emptyRecord() });
  const one = meet(core.emptyRecord(), 'one'), two = meet(core.emptyRecord(), 'two');
  assert.deepEqual(await put(0, one), [200, { rev: 1 }]);
  for (const stale of [0, 5]) {
    const [status, body] = await put(stale, two);
    assert.equal(status, 409); assert.equal(body.rev, 1); assert.deepEqual(Object.keys(body.record.items), ['one']);
  }
  assert.deepEqual(await put(1, two), [200, { rev: 2 }]);
  assert.deepEqual((await (await hit('/api/learner', { cookie: signedIn(2, 'v') })).json()).rev, 0, 'another account sees nothing of it');
});

test('learner: a body that is no record is refused, broken parts are not stored', async () => {
  const cookie = signedIn(1, 'u'), put = (body) => hit('/api/learner', { method: 'PUT', cookie, body });
  for (const bad of ['{', 'null', {}, { base: 0 }, { base: '0', record: core.emptyRecord() }, { base: -1, record: core.emptyRecord() }, { base: 0, record: { v: 2 } }]) assert.equal((await put(bad)).status, 400, JSON.stringify(bad));
  assert.equal((await put('空'.repeat(640_000))).status, 413);
  await put({ owner: 'openmusic:u', base: 0, record: { v: 1, items: { bad: { card: 1 } }, pins: { x: 5 }, extra: 'x' } });
  assert.equal(db.prepare('SELECT record FROM learners').get().record, JSON.stringify(core.emptyRecord()));
});

// ---- the client on two devices
function device({ jar = {}, origin = SITE } = {}) {
  const store = new Map(), d = { record: core.emptyRecord(), store, jar };
  d.sync = new LearnerSync({ get: () => d.record, set: (r) => { d.record = r; }, storage: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k) } });
  d.sync.call = async function (path, method = 'GET', body) {
    await d.before?.(method);
    const res = await hit(path, { method, body, cookie: jar.cookie, origin: method === 'GET' && origin === SITE ? null : origin });
    const set = res.headers.get('set-cookie'); if (set) jar.cookie = set.split(';')[0];
    const data = await res.json();
    if (!res.ok && res.status !== 409) throw Object.assign(new Error(data.error), { status: res.status });
    return { status: res.status, ...data };
  };
  return d;
}
const enter = (d, who = 'a') => d.sync.signIn(`${who}@example.com`, '123456');

test('sync: what was learned before signing in goes up, and the second device gets it', async () => {
  const phone = device(), laptop = device({ origin: ACADEMY });
  phone.record = recall(meet(phone.record, 'line'), 'line', T0);
  laptop.record = meet(laptop.record, 'unix:pipe');
  await enter(phone); await enter(laptop);
  assert.deepEqual(Object.keys(laptop.record.items).sort(), ['line', 'unix:pipe'], 'one learner, two doors');
  assert.equal(await phone.sync.sync(), true);
  assert.equal(core.canonical(phone.record), core.canonical(laptop.record));
  const { rev } = db.prepare('SELECT rev FROM learners').get();
  await phone.sync.sync(); await laptop.sync.sync();
  assert.equal(db.prepare('SELECT rev FROM learners').get().rev, rev, 'nothing new, nothing written');
});

test('sync: two devices writing at the same moment both keep their work', async () => {
  const phone = device(), laptop = device();
  await enter(phone); await enter(laptop);
  phone.record = meet(phone.record, 'p'); laptop.record = meet(laptop.record, 'l');
  let raced = false; // the laptop saves between the phone's read and its write
  phone.before = async (method) => { if (method === 'PUT' && !raced) { raced = true; await laptop.sync.sync(); } };
  await phone.sync.sync();
  assert.ok(raced);
  assert.deepEqual(Object.keys(JSON.parse(db.prepare('SELECT record FROM learners').get().record).items).sort(), ['l', 'p']);
});

test('sync: an attempt made while a sync is running is not lost', async () => {
  const d = device(); await enter(d);
  d.record = meet(d.record, 'first');
  d.before = async (method) => { if (method === 'PUT' && !d.record.items.late) { d.record = meet(d.record, 'late'); d.sync.sync(); } };
  await d.sync.sync();
  assert.deepEqual(Object.keys(JSON.parse(db.prepare('SELECT record FROM learners').get().record).items).sort(), ['first', 'late']);
});

const stored = () => Object.fromEntries(db.prepare('SELECT owner, record FROM learners').all().map((r) => [r.owner, Object.keys(JSON.parse(r.record).items).sort().join()]));

test('sync: signing out leaves an empty browser; the next person neither sees nor feeds the first account', async () => {
  const d = device(); d.record = meet(d.record, 'mine');
  await enter(d, 'a'); await d.sync.signOut();
  assert.deepEqual(Object.keys(d.record.items), []);
  d.record = meet(d.record, 'b before sign-in');
  await enter(d, 'b');
  d.record = meet(d.record, 'theirs'); await d.sync.sync(); await d.sync.signOut();
  await enter(d, 'a');
  assert.deepEqual(Object.keys(d.record.items), ['mine']);
  assert.deepEqual(stored(), { 'openmusic:u-a': 'mine', 'openmusic:u-b': 'b before sign-in,theirs' });
});

test('sync: an account changed by another tab between read and write does not mix two records', async () => {
  const d = device(), other = device();
  d.record = meet(d.record, 'a-line'); await enter(d, 'a'); d.record = meet(d.record, 'a-new'); // both accounts are at rev 1
  await enter(other, 'b'); other.record = meet(other.record, 'b-line'); await other.sync.sync();
  let swapped = false;
  d.before = async (method) => { if (method === 'PUT' && !swapped) { swapped = true; d.jar.cookie = other.jar.cookie; } };
  await d.sync.sync();
  assert.ok(swapped);
  assert.deepEqual(stored(), { 'openmusic:u-a': 'a-line', 'openmusic:u-b': 'b-line' });
  assert.deepEqual(Object.keys(d.record.items), ['b-line']);
  assert.ok(JSON.parse(d.store.get('dawn-learner-v1@openmusic:u-a')).items['a-new'], 'kept for its owner');
});

test('sync: a closing page saves with one request, and only when there is something to save', async () => {
  const d = device(); await enter(d);
  const calls = []; d.before = async (method) => { calls.push(method); };
  await d.sync.leave(); assert.deepEqual(calls, []);
  d.record = meet(d.record, 'last'); d.sync.changed(); await d.sync.leave();
  assert.deepEqual([calls, stored()], [['PUT'], { 'openmusic:u-a': 'last' }]);
  d.record = meet(d.record, 'again'); d.sync.changed(); await d.sync.leave();
  assert.equal(stored()['openmusic:u-a'], 'again,last', 'the next one knows the new rev');
});

test('sync: signing out unsaved keeps the work for the next sign-in; a first look that failed is asked again', async () => {
  const d = device(); await enter(d);
  d.record = meet(d.record, 'unsaved');
  d.before = async (method) => { if (method === 'PUT') throw new Error('too-large'); };
  await assert.rejects(d.sync.signOut(), /not-saved/);
  await d.sync.signOut({ unsaved: true });
  assert.deepEqual([d.sync.user, Object.keys(d.record.items)], [null, []]);
  d.before = null; await enter(d);
  assert.equal(stored()['openmusic:u-a'], 'unsaved');
  const late = device({ jar: d.jar }); down = true; await late.sync.start();
  assert.deepEqual([late.sync.user, late.sync.state], [null, 'failed']);
  down = false; await late.sync.resume();
  assert.deepEqual(Object.keys(late.record.items), ['unsaved']);
});

test('sync: a failed save says so and keeps the record; signing out waits for a save', async () => {
  const d = device(); await enter(d);
  d.record = meet(d.record, 'x'); down = true;
  assert.equal(await d.sync.sync(), false);
  assert.equal(d.sync.state, 'failed');
  assert.ok(d.sync.user && d.record.items.x);
  await assert.rejects(d.sync.signOut(), /not-saved/);
  assert.ok(d.sync.user, 'still signed in');
  down = false; sessions.clear();
  assert.equal(await d.sync.sync(), false);
  assert.deepEqual([d.sync.user, d.sync.state], [null, 'off'], 'a session ended elsewhere is a sign-out');
  const e = device(); await enter(e); sessions.clear();
  await e.sync.signOut(); assert.equal(e.sync.user, null, 'an expired session can still be signed out of');
});
