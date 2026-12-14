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
const DA_JS = SCRIPTS.find((s) => s.includes('window.DA'));
const ONCLICK = HTML.match(/class="langbtn" onclick="([^"]+)"/)[1];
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

function page({ storage = {}, brokenStorage = false, language = 'en-US', dnt = null, scripts = [LANG_JS, DA_JS] } = {}) {
  const listeners = { window: {}, document: {} };
  const on = (bag) => (type, fn) => { (bag[type] ||= []).push(fn); };
  const buttons = [{ textContent: '繁中' }];
  const beacons = [];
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
      sendBeacon: (url, blob) => { beacons.push({ url, blob }); return true; },
    },
    location: { href: SITE + '/', pathname: '/', host: 'openlanguage.dawnstudio.app', origin: SITE },
    crypto: { randomUUID: () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}` },
    innerWidth: 1280,
    addEventListener: on(listeners.window),
    setInterval: () => 1, clearInterval: () => {},
    Blob, URL, JSON, Date, Math, Object, String, parseInt, Error,
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  for (const s of scripts) vm.runInContext(s, ctx);
  const fire = (bag, type, ev = {}) => (listeners[bag][type] || []).forEach((fn) => fn(ev));
  return {
    ctx, ls, buttons, beacons, document, listeners, fire,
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
  assert.equal(ev[2].properties.duration_bucket, '<60');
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

// ------------------------------------------------------------------ static wiring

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
