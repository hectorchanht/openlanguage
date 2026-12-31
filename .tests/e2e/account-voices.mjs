// Account, other voices and sing-back in a real Chrome at 320 px. Songs and audio are real; the microphone is
// Chrome's fake device; the account API is a stand-in in this file (a real sign-in needs a mailbox).
// Run it like learn.mjs: .tests/README.md
import { chromium } from 'playwright-core';
import assert from 'node:assert/strict';
const BASE = process.argv[2] ?? 'http://localhost:8788', OUT = process.argv[3];
const b = await chromium.launch({ channel: 'chrome', args: ['--autoplay-policy=no-user-gesture-required', '--mute-audio', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] });
const log = (s) => console.log(s), errs = [];
const cloud = { user: null, rev: 0, record: { v: 1, items: {}, pins: {} }, down: false, puts: 0 };
async function open() {
  const ctx = await b.newContext({ viewport: { width: 320, height: 640 }, deviceScaleFactor: 2, locale: 'zh-HK', permissions: ['microphone'] });
  await ctx.addInitScript(() => { window.SpeechRecognition = window.webkitSpeechRecognition = class { start() {} stop() {} abort() { this.onerror({ error: 'aborted' }); } }; });
  await ctx.route('**/us.i.posthog.com/**', (r) => r.abort());
  await ctx.route('**/api/account', (r) => {
    const q = r.request(), body = q.postDataJSON?.(), send = (status, x) => r.fulfill({ status, json: x });
    if (cloud.down) return send(502, { error: 'openmusic-unreachable' });
    if (q.method() === 'DELETE') { ctx.user = null; return send(200, { user: null }); }
    if (q.method() === 'GET') return send(200, { user: ctx.user ?? null });
    if (!body.code) return send(200, { sent: true });
    if (body.code !== '123456') return send(401, { error: 'bad-code' });
    ctx.user = { id: 'u', email: body.email }; return send(200, { user: ctx.user });
  });
  await ctx.route('**/api/learner', (r) => {
    if (cloud.down) return r.fulfill({ status: 502, json: {} });
    if (!ctx.user) return r.fulfill({ status: 401, json: {} });
    const now = { owner: 'openmusic:u', rev: cloud.rev, record: cloud.record };
    if (r.request().method() === 'GET') return r.fulfill({ json: now });
    const { base, record } = r.request().postDataJSON();
    if (base !== cloud.rev) return r.fulfill({ status: 409, json: now });
    cloud.record = record; cloud.puts++; return r.fulfill({ json: { rev: ++cloud.rev } });
  });
  const p = await ctx.newPage(); p.on('pageerror', (e) => errs.push(e.message));
  return p;
}
const fits = async (p, what) => { assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), what + ' overflows'); assert.ok(!/null|undefined|\[object/.test(await p.evaluate(() => document.body.innerText)), what + ' prints null'); };
const snap = async (p, n) => { if (OUT) { await p.waitForTimeout(400); await p.screenshot({ path: `${OUT}/${n}.png` }); } };
const enter = async (p) => { await p.fill('#email', 'a@example.com'); await p.click('#account button[type=submit]'); await p.fill('#code', '123456'); await p.click('#account button[type=submit]'); await p.waitForSelector('#account .pill-known'); };

// a song many singers recorded; the line is looked up on the page, so no lyric is written here
const p = await open();
const { songs } = await (await p.request.get(BASE + '/api/search?q=' + encodeURIComponent('夜に駆ける YOASOBI'))).json();
const song = songs[0]; assert.ok(song, 'search found the song');
await p.goto(`${BASE}/learn?${new URLSearchParams({ song: song.id, t: song.title, a: song.artist, d: String(Math.round(song.seconds)) })}`);
await p.locator('.line').nth(12).click(); await p.waitForSelector('#voices .btn');
await p.click('#voices .btn'); await p.waitForSelector('#voices .voice', { timeout: 30000 });
log(`voices: ${await p.locator('.voice').count()}`); assert.ok(await p.locator('.voice').count() >= 2); await fits(p, 'voices');
await p.locator('.voice').first().click(); await p.waitForSelector('.voice.on'); await p.waitForFunction(() => document.querySelector('.btn-play').textContent.includes('循環'));
await p.locator('.voice').first().scrollIntoViewIfNeeded(); await snap(p, 'a1-voices');
await p.waitForTimeout(3000); assert.equal(await p.locator('.voice.on').count(), 1, 'the other voice loops');
await p.locator('.voice').nth(1).click(); await p.waitForTimeout(1500); assert.deepEqual(await p.locator('.voice').evaluateAll((x) => x.map((e) => e.classList.contains('on')).slice(0, 2)), [false, true]);
await p.click('.btn-play'); await p.waitForFunction(() => !document.querySelector('.voice.on')); log('one voice at a time');

// sing back: record, stop, hear the singer once and then the learner
await p.click('.btn-take'); await p.waitForSelector('.btn-take.live'); assert.ok((await p.textContent('.btn-play')).includes('循環'), 'the song stops while recording');
await p.waitForTimeout(1500); await p.click('.btn-take'); await p.waitForSelector('#take .btn:nth-child(2)'); await fits(p, 'take');
await p.locator('#take').scrollIntoViewIfNeeded(); await snap(p, 'a2-take');
await p.evaluate(() => { const play = HTMLMediaElement.prototype.play; window.__played = []; HTMLMediaElement.prototype.play = function () { window.__played.push(this.src.slice(0, 5)); return play.call(this); }; });
await p.click('#take .btn:nth-child(2)'); await p.waitForFunction(() => window.__played.length === 2, null, { timeout: 25000 });
assert.deepEqual(await p.evaluate(() => window.__played), ['https', 'blob:']); log('singer, then me');
await p.click('.btn-say'); await p.waitForSelector('.btn-say.live'); assert.equal(await p.locator('#take .btn').count(), 1, 'the voice check takes the microphone over'); await p.click('.btn-play');

// account: wrong code, right code, the record goes up, a second device gets it
await p.goto(BASE + '/learn'); await p.waitForSelector('#email'); await p.locator('#account').scrollIntoViewIfNeeded(); await fits(p, 'account'); await snap(p, 'a3-email');
await p.fill('#email', 'a@example.com'); await p.click('#account button[type=submit]'); await p.waitForSelector('#code'); await fits(p, 'code'); await snap(p, 'a4-code');
await p.fill('#code', '000000'); await p.click('#account button[type=submit]'); await p.waitForSelector('#account [role=alert]'); log('wrong code: ' + await p.textContent('#account [role=alert]'));
await p.fill('#code', '123456'); await p.click('#account button[type=submit]'); await p.waitForSelector('#account .pill-known'); await fits(p, 'signed in'); await snap(p, 'a5-in');
assert.equal(Object.keys(cloud.record.items).length, 1, 'the line learned before signing in is saved');
// a card learned in OpenAcademy lives in the same record: kept, and not listed as a song here
cloud.record.items['unix:pipe'] = { ...Object.values(cloud.record.items)[0], data: { deck: 'unix' } }; cloud.rev++;
const q = await open(); await q.goto(BASE + '/learn'); await q.waitForSelector('#email'); await enter(q);
assert.equal(await q.evaluate(() => Object.keys(JSON.parse(localStorage.getItem('dawn-learner-v1')).items).length), 2); await fits(q, 'home with a card of OpenAcademy');
assert.equal(await q.locator('a.row[href*="song="]').evaluateAll((x) => x.filter((a) => /undefined/.test(a.href)).length), 0); log('second device has the record');
// a failure is said, and signing out does not lose anything
cloud.down = true; await p.locator('#account .btn').last().click(); await p.waitForSelector('#account [role=alert]'); assert.ok(await p.locator('#account .pill-failed').count()); await fits(p, 'failed'); await snap(p, 'a6-failed');
cloud.down = false; await p.locator('#account .btn').last().click(); await p.waitForSelector('#email');
assert.ok(await p.evaluate(() => !localStorage.getItem('dawn-learner-owner') && !document.querySelector('a.row[href*="line="]'))); log('signed out, browser empty');
assert.deepEqual(errs, []); console.log('OK');
await b.close();
