// The whole learning loop in a real Chrome at 320 px, with the real OpenMusic API and real audio; only the
// speech recogniser is a stub. Not part of `npm test` (needs a browser and the network). How to run: .tests/README.md
import { chromium } from 'playwright-core';
import assert from 'node:assert/strict';
const BASE = process.argv[2] ?? 'http://localhost:8788', OUT = process.argv[3];
const FOUND = 'あの日描いた想い消せないまま';
const b = await chromium.launch({ channel: 'chrome', args: ['--autoplay-policy=no-user-gesture-required', '--mute-audio'] });
const ctx = await b.newContext({ viewport: { width: 320, height: 640 }, deviceScaleFactor: 2, locale: 'zh-HK' });
// The recogniser is stubbed: what it "hears" is set by the test. Audio, lyrics and search are real.
await ctx.addInitScript(() => {
  window.__say = [];
  window.SpeechRecognition = window.webkitSpeechRecognition = class { start() { setTimeout(() => { const s = window.__say.shift(); if (s?.startsWith('!')) this.onerror({ error: s.slice(1) }); else this.onresult({ results: [[{ transcript: s }]] }); this.onend(); }, 80); } stop() { this.onend(); } };
});
// analytics must not count test visits
await ctx.route('**/us.i.posthog.com/**', (r) => r.abort());
const p = await ctx.newPage(); const errs = [];
p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => m.type() === 'error' && !/posthog|ERR_FAILED/.test(m.text()) && errs.push(m.text() + ' ' + m.location().url));
const wide = () => p.evaluate(() => document.documentElement.scrollWidth - innerWidth);
const shot = async (n) => { await p.waitForTimeout(700); assert.ok(!/null|undefined/.test(await p.evaluate(() => document.body.innerText)), n + ' prints null'); return snap(n); };
const snap = (n) => OUT && p.screenshot({ path: `${OUT}/${n}.png` });
const t0 = Date.now(), log = (s) => console.log(`${((Date.now() - t0) / 1000).toFixed(1)}s ${s}`);
await p.goto(BASE + '/learn'); await p.waitForSelector('.search');
assert.equal(await p.evaluate(() => document.documentElement.lang), 'zh-Hant');
await shot('1-home'); assert.ok(await wide() <= 0, 'home overflows');
await p.fill('#q', 'ロストライン 茉ひる'); await p.click('.btn-primary');
await p.waitForSelector('#results .row >> nth=2'); await shot('2-results'); assert.ok(await wide() <= 0, 'results overflow');
log('results: ' + await p.locator('#results .row').count());
await p.locator('#results .row').first().click(); await p.waitForSelector('.line'); await shot('3-song'); assert.ok(await wide() <= 0);
log('lines: ' + await p.locator('.lines > li').count());
await p.locator('.line', { hasText: FOUND }).first().click(); await p.waitForSelector('.trainer');
// Audio has no element in the page, so read it through the button and the patched prototype.
await p.waitForFunction(() => document.querySelector('.btn-play')?.textContent.includes('暫停'), null, { timeout: 15000 });
log('playing; kana: ' + (await p.locator('.kana').allTextContents()).join('|') + ' romaji: ' + (await p.locator('.romaji').allTextContents()).join(' '));
await shot('4-trainer'); assert.ok(await wide() <= 0, 'trainer overflows');
await p.waitForTimeout(6000); // more than one loop of the line
await p.locator('.word', { hasText: '想い' }).click(); await p.waitForSelector('.word-panel'); log('dictionary: ' + decodeURIComponent(await p.getAttribute('.word-panel a', 'href'))); await p.locator('.meaning .link').click(); await p.waitForSelector('.meaning > p'); log('line meaning: ' + await p.textContent('.meaning > p')); await p.waitForTimeout(600); await shot('5-word'); assert.ok(await wide() <= 0, 'word panel overflows');
const say = async (s) => { await p.evaluate((x) => window.__say.push(x), s); await p.click('.btn-say'); await p.waitForFunction(() => !document.querySelector('.btn-say.live') && document.querySelector('.result').childElementCount); };
await say('あの日描いた'); assert.ok(await p.locator('mark').count() > 0); await p.locator('.gate').scrollIntoViewIfNeeded(); await shot('6-miss');
await say('!not-allowed'); log('blocked mic: ' + await p.textContent('.result'));
for (let i = 0; i < 3; i++) await say('あの日描いた思い、消せないまま');
log('verdict: ' + await p.textContent('.verdict') + ' / ' + await p.locator('.result .muted').first().textContent()); await p.locator('.gate').scrollIntoViewIfNeeded(); await shot('7-recalled');
assert.equal(await p.locator('.verdict-recalled').count(), 1); assert.ok((await p.locator('.romaji').count()) === 0, 'romaji fades after recall');
assert.match(await p.textContent('#said'), /已記住/, 'verdict announced');
// the singer cannot answer: a never-ending mic session is dropped when the loop starts
await p.evaluate(() => { const R = window.SpeechRecognition.prototype; window.__start = R.start; R.start = function () { window.__rec = this; }; R.abort = function () { window.__aborted = true; this.onerror({ error: 'aborted' }); }; });
await p.click('.btn-say'); await p.waitForSelector('.btn-say.live'); await p.click('.btn-play'); await p.waitForFunction(() => window.__aborted && !document.querySelector('.btn-say.live')); await p.click('.btn-play');
await p.evaluate(() => { window.SpeechRecognition.prototype.start = window.__start; }); log('loop drops the mic');
// typed text stays with its line, focus stays on Next
await p.fill('#typed', 'abc'); await p.focus('[data-id=next]'); await p.keyboard.press('Enter'); await p.waitForTimeout(200);
assert.deepEqual(await p.evaluate(() => [document.getElementById('typed').value, document.activeElement.dataset.id]), ['', 'next']); await p.click('[data-id=prev]'); await p.click('.btn-play');
const rec = await p.evaluate(() => JSON.parse(localStorage.getItem('dawn-learner-v1')));
const [id, it] = Object.entries(rec.items)[0]; log(`stored: ${id} ms=${Math.round(it.ms)} due=${it.card.due}`); assert.ok(it.ms > 5000 && it.ms < 60000);
// a long line, then other languages of the page
await p.click('.langbtn'); await p.waitForFunction(() => document.querySelector('.btn-say').textContent.includes('Say')); assert.ok(await wide() <= 0, 'EN trainer overflows'); await shot('8-en');
const over = await p.evaluate(() => { const bad = []; const n = document.querySelectorAll('.lines > li').length; for (let i = 0; i < n; i++) { document.querySelectorAll('.lines > li')[i].querySelector('.line')?.click(); if (!document.querySelectorAll('.lines > li')[i].querySelector('.trainer')) bad.push('closed ' + i); if (document.documentElement.scrollWidth > innerWidth) bad.push('wide ' + i); } return bad; }); assert.deepEqual(over, []);
log('every line opens, none overflows');
// review: make the line due, open from home
await p.evaluate(() => { const r = JSON.parse(localStorage.getItem('dawn-learner-v1')); for (const i of Object.values(r.items)) if (i.card.reps) i.card.due = '2026-01-01T00:00:00.000Z'; localStorage.setItem('dawn-learner-v1', JSON.stringify(r)); });
await p.goto(BASE + '/learn'); await p.waitForSelector('.pill-due'); await shot('9-due'); await p.locator('.row', { has: p.locator('.pill-due') }).click(); await p.waitForSelector('.trainer');
await p.waitForTimeout(500); assert.ok((await p.textContent('.btn-play')).includes('Loop'), 'a review opens silent');
await p.goBack(); await p.waitForSelector('.search'); 
await p.emulateMedia({ colorScheme: 'light' }); await p.click('[data-theme-toggle]'); await shot('10-light');
// another tab learning does not wipe what is being typed; a search left behind still arrives
await p.fill('#q', '空'); const p2 = await ctx.newPage(); await p2.goto(BASE + '/learn'); await p2.evaluate(() => { const r = JSON.parse(localStorage.getItem('dawn-learner-v1')); r.pins.x = 'y'; localStorage.setItem('dawn-learner-v1', JSON.stringify(r)); }); await p2.close(); await p.waitForTimeout(300); assert.equal(await p.inputValue('#q'), '空');
await p.route('**/api/search**', async (r) => { await new Promise((f) => setTimeout(f, 800)); r.continue(); }); await p.click('.btn-primary'); await p.locator('.row', { has: p.locator('.pill-due') }).click(); await p.waitForTimeout(2500); await p.goBack(); await p.waitForSelector('#results .row'); await p.unroute('**/api/search**'); log('search survives leaving the page');
// failures are named
await p.route('**/api/search**', (r) => r.fulfill({ status: 502, body: '{}' })); await p.fill('#q', 'x'); await p.click('.btn-primary'); await p.waitForSelector('[role=alert]'); log('offline: ' + await p.textContent('#results [role=alert]'));
await p.setViewportSize({ width: 1100, height: 800 }); await p.goto(BASE + '/learn?song=3396263335&t=ロストライン&a=x&line=' + encodeURIComponent(FOUND)); await p.waitForSelector('.trainer'); await shot('11-wide');
console.log('page errors:', JSON.stringify([...new Set(errs)].filter((e) => !/502/.test(e))));
await b.close();
