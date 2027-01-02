// Behaviour tests for index.html's inline scripts: the EN / 繁中 language toggle
// and the Dawn Analytics wiring this page adds (privacy guardrails as shipped here).
// .smoke/check-site.py only proves the toggle markers exist; nothing ran the code.
//
//   node --test .tests/
//
// Stdlib only (node:test + node:vm, Node >= 18). The page's own <script> blocks run
// in a vm context against a small fake DOM, so no browser or npm install is needed.
// Lives in a dot-dir, so the Pages deploy never ships it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const HTML = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const SCRIPTS = [...HTML.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
const LANG_JS = SCRIPTS.find((s) => s.includes('function setLang'));
const DA_JS = SCRIPTS.find((s) => s.includes('window.DA ='));
const SWITCH_JS = SCRIPTS.find((s) => s.includes('statsSwitch'));
const MARKUP = HTML.replace(/<(script|style)\b[\s\S]*?<\/\1>/g, '');
const ONCLICK = HTML.match(/class="[^"]*\blangbtn\b[^"]*" onclick="([^"]+)"/)[1];
const SITE = 'https://openlanguage.dawnstudio.app';

// ------------------------------------------------------------------ fake page

function fakeStorage(seed = {}, { broken = false } = {}) {
  const m = new Map(Object.entries(seed));
  const guard = () => { if (broken) throw new Error('SecurityError: storage disabled'); };
  return {
    map: m,
    getItem: (k) => (guard(), m.has(k) ? m.get(k) : null),
    setItem: (k, v) => (guard(), m.set(k, String(v))),
    removeItem: (k) => (guard(), m.delete(k)),
  };
}

function el(attrs = {}, parent = null) {
  return {
    attrs, parentNode: parent, href: attrs.href,
    getAttribute: (k) => (k in attrs ? attrs[k] : null),
    closest(sel) {
      if (sel !== 'a[href]') return null;
      for (let n = this; n && n.getAttribute; n = n.parentNode) if (n.attrs.href) return n;
      return null;
    },
  };
}

function page({ storage = {}, brokenStorage = false, language = 'en-US', dnt = null, scripts = [LANG_JS, DA_JS], width = 1280, beacon = 'ok', uuid = true } = {}) {
  const listeners = { window: {}, document: {} };
  const on = (bag) => (type, fn) => { (bag[type] ||= []).push(fn); };
  const buttons = [{ textContent: '繁中' }];
  const beacons = [];
  const fetches = [];
  const timers = [];
  let clock = 0; // ms added to the real time, see tick()
  class FakeDate extends Date {
    constructor(...a) { super(...(a.length ? a : [Date.now() + clock])); }
    static now() { return Date.now() + clock; }
  }
  const document = {
    documentElement: { lang: 'en' },
    visibilityState: 'visible',
    querySelectorAll: (sel) => (sel === '.langbtn' ? buttons : []),
    addEventListener: on(listeners.document),
  };
  const ls = fakeStorage(storage, { broken: brokenStorage });
  let n = 0;
  const ctx = {
    document,
    localStorage: ls,
    navigator: {
      language,
      doNotTrack: dnt,
      sendBeacon: beacon === 'missing' ? undefined : (url, blob) => {
        if (beacon === 'throws') throw new Error('blocked');
        if (beacon === 'refused') return false;
        beacons.push({ url, blob });
        return true;
      },
    },
    location: { href: SITE + '/', pathname: '/', host: 'openlanguage.dawnstudio.app', origin: SITE },
    crypto: uuid ? { randomUUID: () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}` } : {},
    fetch: (url, opts) => { fetches.push({ url, opts }); return Promise.reject(new Error('offline')); },
    innerWidth: width,
    addEventListener: on(listeners.window),
    setInterval: (fn, ms) => timers.push({ fn, ms }), clearInterval: (id) => { timers[id - 1].cleared = true; },
    Blob, URL, JSON, Date: FakeDate, Math, Object, String, parseInt, Error,
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  for (const s of scripts) vm.runInContext(s, ctx);
  const fire = (bag, type, ev = {}) => (listeners[bag][type] || []).forEach((fn) => fn(ev));
  return {
    ctx, ls, buttons, beacons, fetches, timers, document, listeners, fire,
    tick: (ms) => { clock += ms; },
    click: (target) => fire('document', 'click', { target }),
    toggle: () => vm.runInContext(ONCLICK, ctx),
    // every event sent so far, decoded from the beacon payloads
    async sent() {
      const out = [];
      for (const b of beacons) out.push(...JSON.parse(await b.blob.text()).batch.map((e) => ({ ...e, url: b.url })));
      return out;
    },
  };
}

// ------------------------------------------------------------------ language toggle

test('lang: English browser with no saved choice gets EN, button offers 繁中', () => {
  const p = page({ language: 'en-GB', scripts: [LANG_JS] });
  assert.equal(p.document.documentElement.lang, 'en');
  assert.equal(p.buttons[0].textContent, '繁中');
});

test('lang: Chinese browser (zh-HK, zh-TW, zh-CN) opens in 繁中, button offers EN', () => {
  for (const language of ['zh-HK', 'zh-TW', 'zh-CN', 'ZH']) {
    const p = page({ language, scripts: [LANG_JS] });
    assert.equal(p.document.documentElement.lang, 'zh-Hant', language);
    assert.equal(p.buttons[0].textContent, 'EN', language);
  }
});

test('lang: a saved choice beats the browser language', () => {
  const p = page({ language: 'zh-HK', storage: { lang: 'en' }, scripts: [LANG_JS] });
  assert.equal(p.document.documentElement.lang, 'en');
});

test('lang: the header button flips both ways and remembers the choice', () => {
  const p = page({ scripts: [LANG_JS] });
  p.toggle();
  assert.equal(p.document.documentElement.lang, 'zh-Hant');
  assert.equal(p.ls.map.get('lang'), 'zh');
  assert.equal(p.buttons[0].textContent, 'EN');
  p.toggle();
  assert.equal(p.document.documentElement.lang, 'en');
  assert.equal(p.ls.map.get('lang'), 'en');
  assert.equal(p.buttons[0].textContent, '繁中');
});

test('lang: blocked localStorage (private mode) still renders and toggles', () => {
  const p = page({ brokenStorage: true, language: 'zh-TW', scripts: [LANG_JS] });
  // getItem throws before navigator is read, so the page falls back to EN
  assert.equal(p.document.documentElement.lang, 'en');
  assert.doesNotThrow(() => p.toggle());
  assert.equal(p.document.documentElement.lang, 'zh-Hant');
});

test('lang: the lang code setLang writes is the one the CSS switches on', () => {
  // setLang sets zh-Hant; the show/hide rules must key on exactly that value
  assert.match(HTML, /html\[lang="zh-Hant"\] \[data-lang="zh"\]\{display:block\}/);
  assert.match(HTML, /html\[lang="zh-Hant"\] \[data-lang="en"\]\{display:none\}/);
  assert.match(HTML, /\[data-lang="zh"\]\{display:none\}/);
});

test('lang: every EN block has a 繁中 twin of the same tag, in order', () => {
  const body = HTML.slice(HTML.indexOf('<body'));
  const tags = [...body.matchAll(/<(span|div) data-lang="(en|zh)"/g)].map((m) => m[1] + ':' + m[2]);
  assert.ok(tags.length >= 10, 'expected bilingual copy');
  for (let i = 0; i < tags.length; i += 2) {
    const [tagA, a] = tags[i].split(':');
    const [tagB, b] = (tags[i + 1] || ':').split(':');
    assert.deepEqual([a, b, tagA], ['en', 'zh', tagB], `pair at #${i / 2}: ${tags[i]} / ${tags[i + 1]}`);
  }
});

// ------------------------------------------------------------------ analytics wiring

test('analytics: a visit sends session_start, pageview and session_end for this site', async () => {
  const p = page();
  p.fire('window', 'pagehide');
  const ev = await p.sent();
  assert.deepEqual(ev.map((e) => e.event), ['session_start', 'pageview', 'session_end']);
  for (const e of ev) {
    assert.equal(e.url, 'https://us.i.posthog.com/batch/');
    assert.equal(e.properties.game, 'openlanguage');
    assert.equal(e.properties.product_type, 'site');
  }
  assert.equal(ev[1].properties.page, '/');
  assert.equal(ev[2].properties.duration_s, '<60');
});

test('analytics: every event carries the no-IP / no-person guardrails', async () => {
  const p = page();
  p.ctx.DA.track('probe', { $ip: '203.0.113.9', $set: { email: 'a@b.co' }, ok: 1 });
  p.fire('window', 'pagehide');
  const ev = await p.sent();
  assert.ok(ev.length >= 3);
  for (const e of ev) {
    assert.equal(e.properties.$ip, '0.0.0.0', e.event);
    assert.equal(e.properties.$geoip_disable, true, e.event);
    assert.equal(e.properties.$process_person_profile, false, e.event);
    assert.equal(e.properties.$set, undefined, e.event);
    assert.match(e.distinct_id, /^[0-9a-f-]{36}$/);
  }
  assert.equal(ev.find((e) => e.event === 'probe').properties.ok, 1);
});

test('analytics: Do-Not-Track sends nothing and stores no ID', async () => {
  const p = page({ dnt: '1' });
  p.fire('window', 'pagehide');
  assert.equal(p.beacons.length, 0);
  assert.equal(p.ls.map.has('dawn-anon-id'), false);
});

test('analytics: a stored opt-out sends nothing', () => {
  const p = page({ storage: { 'dawn-analytics-off': '1' } });
  p.fire('window', 'pagehide');
  assert.equal(p.beacons.length, 0);
});

test('analytics: DA.setOptOut(true) stops collection and forgets the ID', async () => {
  const p = page();
  assert.ok(p.ls.map.get('dawn-anon-id'));
  p.ctx.DA.setOptOut(true);
  const before = (await p.sent()).length;
  p.ctx.DA.track('after', {});
  p.fire('window', 'pagehide');
  assert.equal((await p.sent()).length, before, 'nothing after opt-out');
  assert.equal(p.ls.map.get('dawn-analytics-off'), '1');
  assert.equal(p.ls.map.has('dawn-anon-id'), false);
});

test('analytics: the event lang follows the page language toggle', async () => {
  const p = page();
  p.toggle();
  p.fire('window', 'pagehide');
  const end = (await p.sent()).find((e) => e.event === 'session_end');
  assert.equal(end.properties.lang, 'zh-Hant');
});

test('analytics: outbound fires for other hosts only, with host not full URL', async () => {
  const p = page();
  const footer = el({});
  p.click(el({ href: 'https://openmusic.dawnstudio.app/?ref=x#y' }, footer));
  p.click(el({ href: SITE + '/#roadmap' }, footer));
  p.click(el({}, el({ href: 'https://dawnstudio.app/privacy' }, footer))); // click on a child of the link
  p.fire('window', 'pagehide');
  const out = (await p.sent()).filter((e) => e.event === 'outbound').map((e) => e.properties.dest);
  assert.deepEqual(out, ['openmusic.dawnstudio.app', 'dawnstudio.app']);
});

test('analytics: a data-cta element fires cta_click', async () => {
  const p = page();
  p.click(el({}, el({ 'data-cta': 'join' })));
  p.fire('window', 'pagehide');
  const cta = (await p.sent()).filter((e) => e.event === 'cta_click');
  assert.deepEqual(cta.map((e) => e.properties.cta_id), ['join']);
});

test('analytics: client errors are scrubbed of quotes, e-mails, long numbers and queries', async () => {
  const p = page();
  p.fire('window', 'error', {
    message: 'Uncaught SyntaxError: bad "secret text" from jo@example.com order 1234567',
    filename: SITE + '/index.html?token=abc#frag', lineno: 3, colno: 9,
  });
  const err = (await p.sent()).find((e) => e.event === 'error');
  assert.ok(err, 'error event sent at once');
  assert.equal(err.properties.message, 'SyntaxError: bad "..." from [email] order #');
  assert.equal(err.properties.source, '/index.html');
  assert.equal(err.properties.line, 3);
});

test('analytics: at most 5 error events per page load, duplicates once', async () => {
  const p = page();
  for (let i = 0; i < 3; i++) p.fire('window', 'error', { message: 'same', filename: '', lineno: 1 });
  for (let i = 0; i < 10; i++) p.fire('window', 'error', { message: 'e' + i, filename: '', lineno: 1 });
  const errs = (await p.sent()).filter((e) => e.event === 'error');
  assert.equal(errs.length, 5);
});

test('analytics: a failed resource load (bare Event) is not reported as a JS error', async () => {
  const p = page();
  p.fire('window', 'error', { type: 'error' });
  assert.equal((await p.sent()).filter((e) => e.event === 'error').length, 0);
});

// ------------------------------------------------------------------ the statistics switch

function withSwitch(opts) {
  const p = page(opts);
  const sw = { attrs: {}, disabled: false, setAttribute: (k, v) => { sw.attrs[k] = v; }, addEventListener: (_, fn) => { sw.press = fn; } };
  p.document.getElementById = (id) => (id === 'statsSwitch' ? sw : null);
  vm.runInContext(SWITCH_JS, p.ctx);
  return { ...p, sw, on: () => sw.attrs['aria-checked'] };
}

test('stats switch: the page says what it counts, in both languages, beside one labelled switch', () => {
  assert.equal(MARKUP.match(/id="statsSwitch"/g).length, 1);
  assert.match(MARKUP, /<button[^>]*id="statsSwitch"[^>]*role="switch"/);
  assert.match(MARKUP, /anonymous statistics \(PostHog\)/);
  assert.match(MARKUP, /匿名統計（PostHog）/);
  assert.doesNotMatch(MARKUP, /no trackers/i);
});

test('stats switch: off stops collection now and after a reload, on brings it back', async () => {
  const p = withSwitch();
  assert.equal(p.on(), 'true');
  p.sw.press();
  assert.equal(p.on(), 'false');
  const n = p.beacons.length;
  p.fire('window', 'pagehide');
  assert.equal(p.beacons.length, n);
  const again = withSwitch({ storage: Object.fromEntries(p.ls.map) });
  again.fire('window', 'pagehide');
  assert.deepEqual([again.on(), again.beacons.length], ['false', 0]);
  again.sw.press();
  const back = withSwitch({ storage: Object.fromEntries(again.ls.map) });
  back.fire('window', 'pagehide');
  assert.equal(back.on(), 'true');
  assert.deepEqual(names(await back.sent()), ['session_start', 'pageview', 'session_end']);
});

test('stats switch: Do Not Track reads off and cannot be turned on', () => {
  const p = withSwitch({ dnt: '1' });
  assert.deepEqual([p.on(), p.sw.disabled], ['false', true]);
});

test('the main button carries a data-cta id, so cta_click can fire', () => {
  assert.match(MARKUP, /<a class="cta" href="\/learn" data-cta="learn-first-line">/);
});

// ------------------------------------------------------------------ analytics delivery + identity

const names = (evts) => evts.map((e) => e.event);

test('delivery: queued events go out on the 5 s timer, once', async () => {
  const p = page();
  assert.equal(p.beacons.length, 0, 'nothing sent before the first flush');
  assert.equal(p.timers[0].ms, 5000);
  p.timers[0].fn();
  p.timers[0].fn(); // empty queue: no second request
  assert.equal(p.beacons.length, 1);
  assert.deepEqual(names(await p.sent()), ['session_start', 'pageview']);
});

test('delivery: the 10th queued event flushes without waiting for the timer', async () => {
  const p = page(); // session_start + pageview already queued
  for (let i = 0; i < 7; i++) p.ctx.DA.track('e' + i);
  assert.equal(p.beacons.length, 0);
  p.ctx.DA.track('tenth');
  assert.equal((await p.sent()).length, 10);
});

test('delivery: hiding the tab flushes; becoming visible does not', () => {
  const p = page();
  p.fire('document', 'visibilitychange');
  assert.equal(p.beacons.length, 0);
  p.document.visibilityState = 'hidden';
  p.fire('document', 'visibilitychange');
  assert.equal(p.beacons.length, 1);
});

for (const beacon of ['missing', 'refused', 'throws']) {
  test(`delivery: sendBeacon ${beacon} falls back to a keepalive fetch`, () => {
    const p = page({ beacon });
    assert.doesNotThrow(() => p.fire('window', 'pagehide')); // fake fetch rejects: must stay silent
    assert.equal(p.fetches.length, 1);
    const { url, opts } = p.fetches[0];
    assert.equal(url, 'https://us.i.posthog.com/batch/');
    assert.equal(opts.method, 'POST');
    assert.equal(opts.keepalive, true);
    const body = JSON.parse(opts.body);
    assert.match(body.api_key, /^phc_/);
    assert.deepEqual(names(body.batch), ['session_start', 'pageview', 'session_end']);
  });
}

test('identity: a first visit is new; a later one keeps the ID and reports whole days away', async () => {
  const first = page();
  first.fire('window', 'pagehide');
  const a = await first.sent();
  assert.equal(a[0].properties.is_returning, false);

  const threeAndHalfDays = 3.5 * 86400000;
  const p = page({ storage: { 'dawn-anon-id': a[0].distinct_id, 'dawn-last-visit': String(Date.now() - threeAndHalfDays) } });
  p.fire('window', 'pagehide');
  const b = await p.sent();
  assert.deepEqual(names(b), ['session_start', 'return_visit', 'pageview', 'session_end']);
  assert.equal(b[1].properties.days_since_last, 3);
  assert.ok(b.every((e) => e.distinct_id === a[0].distinct_id && e.properties.is_returning === true));
  assert.ok(Date.now() - Number(p.ls.map.get('dawn-last-visit')) < 60000, 'last visit moved to now');
});

test('identity: resetId sends pending events under the old ID, then only the new one', async () => {
  const p = page();
  const old = p.ls.map.get('dawn-anon-id');
  const fresh = p.ctx.DA.resetId();
  assert.notEqual(fresh, old);
  assert.equal(p.ls.map.get('dawn-anon-id'), fresh);
  p.fire('window', 'pagehide');
  const ev = await p.sent();
  assert.deepEqual(ev.map((e) => [e.event, e.distinct_id]),
    [['session_start', old], ['pageview', old], ['session_end', fresh]]);
  assert.notEqual(ev[2].properties.session_id, ev[0].properties.session_id);
});

test('identity: resetId while opted out clears the ID and creates none', () => {
  const p = page({ storage: { 'dawn-analytics-off': '1', 'dawn-anon-id': 'old' } });
  assert.equal(p.ctx.DA.resetId(), '');
  assert.equal(p.ls.map.has('dawn-anon-id'), false);
  assert.equal(p.beacons.length, 0);
});

test('identity: without crypto.randomUUID the fallback is a valid v4 UUID', () => {
  const ids = new Set();
  for (let i = 0; i < 20; i++) {
    const id = page({ uuid: false }).ls.map.get('dawn-anon-id');
    assert.match(id, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    ids.add(id);
  }
  assert.equal(ids.size, 20);
});

test('identity: blocked storage still counts the visit and never throws', async () => {
  const p = page({ brokenStorage: true });
  p.fire('window', 'pagehide');
  assert.deepEqual(names(await p.sent()), ['session_start', 'pageview', 'session_end']);
});

test('opt-out: turning it back on clears the flag and the next page load collects again', async () => {
  const p = page();
  p.ctx.DA.setOptOut(true);
  assert.equal(p.timers[0].cleared, true);
  p.ctx.DA.setOptOut(false);
  assert.equal(p.ls.map.has('dawn-analytics-off'), false);
  const next = page({ storage: Object.fromEntries(p.ls.map) });
  next.fire('window', 'pagehide');
  assert.equal((await next.sent())[0].properties.is_returning, false, 'the old ID is gone');
});

test('opt-out: set in another tab, it stops this tab at the next event', async () => {
  const p = page();
  p.ls.map.set('dawn-analytics-off', '1');
  p.ctx.DA.track('after');
  p.fire('window', 'pagehide');
  assert.equal(p.beacons.length, 0);
});

test('buckets: platform by viewport width, duration by session length', async () => {
  for (const [width, want] of [[640, 'mobile'], [641, 'tablet'], [1024, 'tablet'], [1025, 'desktop']]) {
    const p = page({ width });
    p.timers[0].fn();
    assert.equal((await p.sent())[0].properties.platform, want, String(width));
  }
  for (const [sec, want] of [[30, '<60'], [90, '60-300'], [600, '300-900'], [1000, '>900']]) {
    const p = page();
    p.tick(sec * 1000);
    p.fire('window', 'pagehide');
    assert.equal((await p.sent()).at(-1).properties.duration_s, want, sec + ' s');
  }
});

test('errors: unhandled rejections are reported, whatever was thrown', async () => {
  const p = page();
  p.fire('window', 'unhandledrejection', { reason: new TypeError('no "name" here') });
  p.fire('window', 'unhandledrejection', { reason: 'plain text' });
  p.fire('window', 'unhandledrejection', { reason: { secret: 'x' } });
  const hostile = { get reason() { throw new Error('nope'); } };
  assert.doesNotThrow(() => p.fire('window', 'unhandledrejection', hostile));
  const errs = (await p.sent()).filter((e) => e.event === 'error').map((e) => e.properties);
  assert.deepEqual(errs.map((e) => e.message),
    ['TypeError: no "..." here', 'plain text', 'non-error rejection', 'unreadable rejection']);
  assert.ok(errs.every((e) => e.error_kind === 'rejection'));
});

// ------------------------------------------------------------------ known bugs
// `todo` tests state the wanted behaviour; they fail today without turning the
// suite red. Drop the todo flag when the canonical dawn-analytics module is fixed.

test('BUG: a page restored from the back/forward cache keeps collecting',
  { todo: 'endSession disables tracking on pagehide; nothing re-enables it on pageshow' }, async () => {
    const p = page();
    p.fire('window', 'pagehide', { persisted: true });
    p.fire('window', 'pageshow', { persisted: true });
    p.click(el({ href: 'https://openmusic.dawnstudio.app/' }));
    p.fire('window', 'pagehide');
    assert.ok(names(await p.sent()).includes('outbound'));
  });

test('BUG: the query of a relative URL is stripped from error messages',
  { todo: 'scrub() only strips queries after http(s)://' }, async () => {
    const p = page();
    p.fire('window', 'error', { message: 'GET /api/me?token=abc failed', filename: '', lineno: 1 });
    const err = (await p.sent()).find((e) => e.event === 'error');
    assert.doesNotMatch(err.properties.message, /token=abc/);
  });

// ------------------------------------------------------------------ static wiring

test('every text has both languages: EN then 繁中, same lists, and the 繁中 is Chinese', () => {
  const parts = MARKUP.split(/(?=<(?:span|div)[^>]*\sdata-lang=")/).slice(1);
  const langs = parts.map((t) => t.match(/data-lang="(\w+)"/)[1]);
  assert.ok(langs.length >= 20, `only ${langs.length}`);
  for (let i = 0; i < parts.length; i += 2) {
    assert.deepEqual(langs.slice(i, i + 2), ['en', 'zh'], parts[i].slice(0, 120));
    assert.match(parts[i + 1], /[\u4e00-\u9fff]/, parts[i + 1].slice(0, 120));
    const items = (t) => (t.match(/<li>/g) || []).length;
    assert.equal(items(parts[i + 1]), items(parts[i]), 'a list item exists in one language only: ' + parts[i].slice(0, 120));
  }
});

test('share card: one title, description and image, and og.png has its declared size', () => {
  const meta = (k) => {
    const all = [...HTML.matchAll(new RegExp(`<meta (?:name|property)="${k}" content="([^"]+)"`, 'g'))];
    assert.equal(all.length, 1, k);
    return all[0][1];
  };
  const title = HTML.match(/<title>([^<]+)<\/title>/)[1];
  for (const k of ['og:title', 'twitter:title']) assert.equal(meta(k), title, k);
  for (const k of ['og:description', 'twitter:description']) assert.equal(meta(k), meta('description'), k);
  for (const k of ['og:image', 'twitter:image']) assert.equal(meta(k), SITE + '/og.png', k);
  const png = fs.readFileSync(path.join(ROOT, 'og.png'));
  assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [+meta('og:image:width'), +meta('og:image:height')]);
});

test('the footer links the family: OpenSchool, OpenTeacher, OpenMusic', () => {
  const footer = MARKUP.match(/<footer[\s\S]*<\/footer>/)[0];
  for (const n of ['openschool', 'openteacher', 'openmusic']) assert.ok(footer.includes(`href="https://${n}.dawnstudio.app/"`), n);
});

test('404.html: links home and is kept out of search results', () => {
  const nf = fs.readFileSync(path.join(ROOT, '404.html'), 'utf8');
  assert.match(nf, /<meta name="robots" content="noindex">/);
  assert.match(nf, /<a href="\/">/);
});

test('site.webmanifest: parses and every icon exists at its declared size', () => {
  const m = JSON.parse(fs.readFileSync(path.join(ROOT, 'site.webmanifest'), 'utf8'));
  assert.equal(m.start_url, '/');
  for (const icon of m.icons) {
    const b = fs.readFileSync(path.join(ROOT, icon.src.replace(/^\//, '')));
    const [w, h] = [b.readUInt32BE(16), b.readUInt32BE(20)];
    assert.equal(`${w}x${h}`, icon.sizes, icon.src);
  }
});
