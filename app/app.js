import * as core from './core.js';
import { judge, PASS_STREAK } from './gate.js';
import { canListen, listen } from './listen.js';
import { LineLoop } from './loop.js';
import { hiragana, kanaOf, lineLang, readLine, romajiOf, songLang, songLines, splitWords } from './reading.js';
import { DEFAULT_TAG, LANGS, STR } from './strings.js';
import { LearnerSync } from './sync.js';
import { canRecord, record as recordTake } from './take.js';
import { toTraditional } from './trad.js';
import { loadTables } from './vendor/furigana.js';
import { otherVersions, sameLine } from './versions.js';

const PREFS_KEY = 'openlanguage-v1-prefs';
const FOUNDING = { id: '3396263335', title: 'ロストライン', artist: '茉ひる/Billy Choi', seconds: 198 };
const app = document.getElementById('app');
const audio = new Audio();

// ---------------------------------------------------------------- state
const read = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
let saved = true;
const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); saved = true; } catch { saved = false; } };

function readPrefs() {
  let p = null;
  try { p = JSON.parse(read(PREFS_KEY)); } catch { /* damaged: start fresh */ }
  return { speed: 1, help: 'auto', offsets: {}, tags: {}, ...(p && typeof p === 'object' ? p : {}) };
}
let record = core.parseRecord(read(core.STORE_KEY));
const prefs = readPrefs();
const setRecord = (r) => { record = r; write(core.STORE_KEY, r); sync?.changed(); };
const savePrefs = () => write(PREFS_KEY, prefs);
// Another tab learned or changed something: take it, never overwrite it with this tab's older copy.
addEventListener('storage', (e) => {
  if (e.key === PREFS_KEY) Object.assign(prefs, readPrefs());
  if (e.key !== core.STORE_KEY) return;
  record = core.parseRecord(e.newValue);
  redrawHome();
});
// a redraw would break an input method mid-word
const redrawHome = () => { if (view.name === 'home' && document.activeElement?.tagName !== 'INPUT') render(); };

let view = { name: 'home', query: '', results: null, status: 'idle' };
let tables = null;
const glosses = new Map();
let session = null; // the microphone, while it listens

const uiLang = () => (document.documentElement.lang === 'zh-Hant' ? 'zh' : 'en');
const t = (k, ...a) => { const s = STR[uiLang()][k]; return typeof s === 'function' ? s(...a) : s; };
const day = (d) => new Intl.DateTimeFormat(uiLang() === 'zh' ? 'zh-HK' : 'en', { month: 'short', day: 'numeric', weekday: 'short' }).format(d);
const itemId = (songId, text) => `${songId.includes(':') ? '' : 'netease:'}${songId}:${text}`; // starts with the music source

// ---------------------------------------------------------------- DOM helpers (text only: lyrics and titles are other people's words)
function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'value') el.value = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  return put(el, kids);
}
/** Replaces what `el` holds; empty slots (null, false) draw nothing. */
function put(el, ...kids) {
  el.replaceChildren(...kids.flat(Infinity).filter((x) => x != null && x !== false));
  return el;
}
const ICONS = {
  play: 'M8 5.5v13l10.5-6.5z', pause: 'M8.5 5.5v13M15.5 5.5v13', prev: 'M14.5 6 8.5 12l6 6', next: 'M9.5 6l6 6-6 6',
  mic: 'M12 3.5a3 3 0 0 1 3 3v5a3 3 0 0 1-6 0v-5a3 3 0 0 1 3-3zM5.5 11a6.5 6.5 0 0 0 13 0M12 17.5v3', stop: 'M7 7h10v10H7z',
  check: 'M5 12.5l4.5 4.5L19 7.5', clock: 'M12 7.5V12l3 2M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16z', dots: 'M6 12h.01M12 12h.01M18 12h.01', ring: 'M12 6a6 6 0 1 0 0 12 6 6 0 0 0 0-12z',
};
function icon(name) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('aria-hidden', 'true'); svg.setAttribute('class', 'icon');
  const p = document.createElementNS(svg.namespaceURI, 'path');
  p.setAttribute('d', ICONS[name]); svg.append(p);
  return svg;
}
const skeleton = (n, cls) => h('div', { class: 'skeletons', 'aria-hidden': 'true' }, Array.from({ length: n }, () => h('div', { class: `skeleton ${cls}` })));

/** Runs `job` with the button locked and a spinner in place of its icon, until the reply is back. */
async function busy(button, job) {
  if (button.disabled) return;
  button.disabled = true; button.classList.add('busy'); button.setAttribute('aria-busy', 'true');
  try { await job(); } finally { button.disabled = false; button.classList.remove('busy'); button.removeAttribute('aria-busy'); }
}

async function api(path, body) {
  const res = await fetch(path, body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {});
  if (!res.ok) throw new Error(`${path.split('?')[0]} ${res.status}`);
  return res.json();
}

// ---------------------------------------------------------------- the player
/** Listening time is kept here at once and goes to the account with the next real change. */
function heard(ms) {
  const id = view.name === 'song' && currentId();
  if (id && record.items[id]) { record = core.addTime(record, id, ms); write(core.STORE_KEY, record); }
}
const loop = new LineLoop(audio, {
  onState: (playing) => {
    if (playing) { voice.pause(); mine.pause(); }
    if (playing && session) { stopListening(); render(); } // the singer must never answer for the learner
    else drawTransport();
  },
  onHeard: heard,
  onError: () => { if (view.name === 'song') { view.audioError = true; drawTransport(); } },
});

// Another singer's version of the open line, and the learner's own recording of it.
const voice = new LineLoop(new Audio(), {
  onState: (playing) => {
    if (playing) { loop.pause(); mine.pause(); if (session) { stopListening(); render(); } }
    drawVoices();
  },
  onHeard: heard,
  onError: () => { const v = view.voices?.list?.[view.voices.at]; if (v) { v.failed = true; drawVoices(); } },
});
const mine = new Audio();

// ---------------------------------------------------------------- home: search, due, learned
let searchRun = 0;
async function search(q) {
  const run = ++searchRun;
  const home = Object.assign(view, { query: q, status: 'loading', results: null });
  drawResults();
  // Two sources side by side: the first to answer is shown at once, the other adds to it. Netease stays on top.
  const found = {};
  let open = SOURCES.length;
  await Promise.all(SOURCES.map(async (from) => {
    try { found[from] = await searchIn(from, q); } catch { /* the other source may still answer */ }
    open--;
    if (run !== searchRun) return;
    const songs = SOURCES.flatMap((x) => found[x] ?? []), failed = !Object.keys(found).length;
    // kept for Back, even when a song is open by now
    Object.assign(home, { status: open && !songs.length ? 'loading' : failed ? 'error' : 'done', more: open > 0, results: failed ? null : songs });
    if (view === home) drawResults();
  }));
}
const SOURCES = ['netease', 'qq'];
const searchIn = async (from, q) => (await api(`/api/search?q=${encodeURIComponent(q)}&from=${from}`)).songs;

const songRow = (s) => h('li', {}, h('a', { class: 'row', href: songUrl(s), onclick: (e) => go(e, s) },
  s.cover ? h('img', { src: s.cover, alt: '', width: 48, height: 48, loading: 'lazy', referrerpolicy: 'no-referrer', onerror: (e) => e.target.remove() }) : null,
  h('span', { class: 'row-text' }, h('strong', {}, s.title), h('span', { class: 'muted' }, String(s.id).startsWith('qq:') ? `${s.artist} · QQ` : s.artist)),
  s.seconds ? h('span', { class: 'muted num' }, `${Math.floor(s.seconds / 60)}:${String(Math.floor(s.seconds % 60)).padStart(2, '0')}`) : null));

function drawResults() {
  const box = document.getElementById('results');
  if (!box) return;
  box.setAttribute('aria-busy', String(view.status === 'loading'));
  if (view.status === 'idle') put(box, h('h2', {}, t('start')), h('ul', { class: 'rows' }, songRow({ ...FOUNDING })));
  else if (view.status === 'loading') put(box, h('h2', {}, t('results')), skeleton(5, 'skeleton-row'));
  else if (view.status === 'error') put(box, h('p', { class: 'notice', role: 'alert' }, t('offline')), h('button', { class: 'btn', onclick: (e) => busy(e.currentTarget, () => search(view.query)) }, t('retry')));
  else if (!view.results.length) put(box, h('p', { class: 'notice' }, t('noResults')));
  else put(box, h('h2', {}, t('results')), h('ul', { class: 'rows' }, view.results.map(songRow)), view.more ? skeleton(1, 'skeleton-row') : null);
}

const lineRow = (it) => h('li', {}, h('a', { class: 'row', href: songUrl(it.data, it.data.text), onclick: (e) => go(e, it.data, it.data.text) },
  h('span', { class: 'row-text' }, h('strong', { lang: it.data.tag }, it.data.text), h('span', { class: 'muted' }, it.data.title)), pill(it)));

/** The record is shared with OpenAcademy, whose cards have no song to open here. */
const isLine = (it) => Boolean(it.data?.song && it.data.text);

function drawHome() {
  const now = Date.now(), due = core.dueItems(record, now).filter(isLine);
  const known = Object.entries(record.items).map(([id, it]) => ({ id, ...it })).filter((it) => isLine(it) && it.card.reps > 0 && !core.isDue(it, now));
  const field = h('input', { id: 'q', type: 'search', name: 'q', autocomplete: 'off', enterkeyhint: 'search', maxlength: 100, value: view.draft ?? view.query, oninput: () => { view.draft = field.value; } });
  const button = h('button', { class: 'btn btn-primary', type: 'submit' }, t('search'));
  put(app,
    h('h1', {}, t('title')), h('p', { class: 'lede' }, t('lede')),
    h('form', { class: 'search', role: 'search', onsubmit: (e) => { e.preventDefault(); const q = field.value.trim(); if (q) busy(button, () => search(q)); else field.focus(); } },
      h('label', { for: 'q' }, t('searchLabel')), h('div', { class: 'search-line' }, field, button)),
    saved ? null : h('p', { class: 'notice', role: 'alert' }, t('storageFull')),
    due.length ? h('section', {}, h('h2', {}, t('due')), h('p', { class: 'muted' }, t('dueNote')), h('ul', { class: 'rows' }, due.map(lineRow))) : null,
    h('section', { id: 'results', 'aria-live': 'polite' }),
    known.length ? h('section', {}, h('h2', {}, t('learned')), h('ul', { class: 'rows' }, known.map(lineRow))) : null,
    h('section', { id: 'account' }), footnote());
  drawResults(); drawAccount();
}

// ---------------------------------------------------------------- the account: one record on every device
const signing = { email: '', sent: false, error: null };
const ACCOUNT_ERROR = { 400: 'badEmail', 401: 'badCode', 429: 'tooMany' };

/** Runs one step of signing in or out behind its button, then shows where that led. */
const step = (button, job) => busy(button, async () => {
  signing.error = null;
  try { await job(); } catch (e) { signing.error = e.message === 'not-saved' ? 'signOutFail' : ACCOUNT_ERROR[e.status] ?? 'accountFail'; }
}).then(() => { drawAccount(); document.querySelector('#account input')?.focus(); });

function drawAccount() {
  const box = document.getElementById('account');
  if (!box) return;
  if (!sync) { put(box); return; } // storage is blocked: there is nothing to keep
  const error = signing.error ? h('p', { class: 'notice', role: 'alert' }, t(signing.error)) : null;
  if (!sync.ready) { put(box, h('h2', {}, t('accountTitle')), skeleton(1, 'skeleton-row')); return; }
  if (sync.user) {
    const [cls, word, ic] = { busy: ['learning', 'syncBusy', 'dots'], ok: ['known', 'syncOk', 'check'], failed: ['failed', 'syncFailed', 'clock'] }[sync.state] ?? ['learning', 'syncBusy', 'dots'];
    put(box, h('h2', {}, t('accountTitle')),
      h('div', { class: 'account-line' }, h('p', {}, `${t('signedInAs')} `, h('strong', {}, sync.user.email)), h('span', { class: `pill pill-${cls}`, role: 'status' }, icon(ic), t(word))), error,
      h('div', { class: 'account-line' }, sync.state === 'failed' ? h('button', { class: 'btn', type: 'button', onclick: () => sync.sync() }, t('syncNow')) : null,
        h('button', { class: 'btn', type: 'button', onclick: (e) => step(e.currentTarget, async () => { await sync.signOut(); Object.assign(signing, { sent: false, email: '' }); }) }, t('signOut'))),
      h('p', { class: 'fine' }, t('sharedNote')));
    return;
  }
  const field = signing.sent
    ? h('input', { id: 'code', type: 'text', inputmode: 'numeric', autocomplete: 'one-time-code', pattern: '[0-9]{6}', maxlength: 6, required: true })
    : h('input', { id: 'email', type: 'email', autocomplete: 'email', maxlength: 254, required: true, value: signing.email, oninput: () => { signing.email = field.value; } });
  const button = h('button', { class: 'btn', type: 'submit' }, t(signing.sent ? 'signIn' : 'sendCode'));
  const send = signing.sent
    ? async () => { await sync.signIn(signing.email, field.value.trim()); Object.assign(signing, { sent: false }); redrawHome(); }
    : async () => { signing.email = field.value.trim(); await sync.requestCode(signing.email); signing.sent = true; };
  put(box, h('h2', {}, t('accountTitle')), h('p', { class: 'muted' }, signing.sent ? t('codeSent', signing.email) : t('accountNote')), error,
    h('form', { class: 'typed', onsubmit: (e) => { e.preventDefault(); step(button, send); } },
      h('label', { for: field.id }, t(field.id)), h('div', { class: 'search-line' }, field, button)),
    signing.sent ? h('button', { class: 'link', type: 'button', onclick: () => { Object.assign(signing, { sent: false, error: null }); drawAccount(); } }, t('otherEmail')) : null);
}

function footnote() {
  const off = read('dawn-analytics-off') === '1';
  return h('div', { class: 'footnote' }, h('p', {}, t('credits')),
    h('button', { class: 'link', type: 'button', onclick: (e) => { globalThis.DA?.setOptOut(!off); e.target.closest('.footnote').replaceWith(footnote()); } }, t(off ? 'statsOff' : 'statsOn')));
}

/** Each state has its own hue, icon and word, so no two read alike. */
function pill(it) {
  const s = !it ? ['new', 'stateNew', 'ring'] : it.card.reps === 0 ? ['learning', 'stateLearning', 'dots'] : core.isDue(it, Date.now()) ? ['due', 'stateDue', 'clock'] : ['known', 'stateKnown', 'check'];
  return h('span', { class: `pill pill-${s[0]}` }, icon(s[2]), t(s[1]));
}

// ---------------------------------------------------------------- song: lines, the open line is the trainer
const songUrl = (s, line) => `/learn?${new URLSearchParams({ song: s.song ?? s.id, t: s.title, a: s.artist, ...(s.seconds ? { d: Math.round(s.seconds) } : {}), ...(line ? { line } : {}) })}`;
const currentLine = () => view.lines?.[view.at];
const currentId = () => currentLine() && itemId(view.song.id, currentLine().text);

function go(e, s, line) {
  if (e.metaKey || e.ctrlKey || e.shiftKey || e.button) return; // new tab, as with any link
  e.preventDefault();
  history.pushState(null, '', songUrl(s, line));
  route();
}

async function openSong(song, wantedLine) {
  const mine = view = { name: 'song', song, status: 'loading', lines: null, at: -1, word: null, result: null, meaning: null, home: view.name === 'home' ? view : view.home };
  render(); scrollTo(0, 0);
  try {
    const [data] = await Promise.all([api(`/api/song?id=${song.id}`), loadReadings()]);
    if (view !== mine) return;
    song.seconds ||= data.seconds;
    const lines = songLines(data.lrc, song.seconds);
    const main = songLang(lines);
    Object.assign(view, { status: lines.length ? 'ready' : 'empty', lines: lines.map((l) => ({ ...l, lang: lineLang(l.text, main) })) });
    loop.offset = prefs.offsets[song.id] ?? 0;
    loop.load([data.audio, data.backup]);
  } catch { if (view !== mine) return; view.status = 'error'; }
  render();
  const at = wantedLine ? view.lines?.findIndex((l) => l.text === wantedLine) ?? -1 : -1;
  if (at >= 0) selectLine(at, false);
}

async function vendorJson(f) {
  const r = await fetch(`/app/vendor/${f}.json`);
  if (!r.ok) throw new Error(`${f} ${r.status}`);
  return r.json();
}

async function loadReadings() {
  if (tables) return;
  tables = loadTables(...await Promise.all(['words', 'kanji', 'variants'].map(vendorJson)));
}

const tagOf = (line) => prefs.tags[`${view.song.id}:${line.lang}`] ?? DEFAULT_TAG[line.lang] ?? DEFAULT_TAG.en;
const langOf = (line) => tagOf(line).split('-')[0];
const spansOf = (line) => readLine(line.text, langOf(line), tables, record.pins);

/** `sound` = start looping at once. A review opens silent: recall first, then listen. */
function selectLine(at, sound = true) {
  const line = view.lines[at];
  if (!line) return;
  stopListening(); dropTake(); voice.pause();
  loop.select(line); // first: it books the time heard so far on the line being left
  Object.assign(view, { at, word: null, result: null, meaning: null, voices: null });
  const { id, title, artist, seconds } = view.song;
  setRecord(core.meet(record, itemId(id, line.text), { song: id, title, artist, seconds, text: line.text, tag: tagOf(line) }, Date.now()));
  history.replaceState(null, '', songUrl(view.song, line.text));
  if (sound) loop.restart(); else loop.pause();
  render();
  document.querySelector('.trainer')?.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
}

function drawSong() {
  const { song, status, lines } = view;
  const head = [
    h('a', { class: 'back', href: '/learn', onclick: (e) => { if (e.metaKey || e.ctrlKey) return; e.preventDefault(); history.pushState(null, '', '/learn'); route(); } }, icon('prev'), t('back')),
    h('h1', { class: 'song-title' }, song.title || t('lines')), song.artist ? h('p', { class: 'muted' }, song.artist) : null];
  const body = status === 'loading' ? [skeleton(8, 'skeleton-line')]
    : status === 'error' ? [h('p', { class: 'notice', role: 'alert' }, t('offline')), h('button', { class: 'btn', onclick: () => openSong(song, currentLine()?.text) }, t('retry'))]
    : status === 'empty' ? [h('p', { class: 'notice' }, t('noLyrics'))]
    : [h('ol', { class: 'lines' }, lines.map((l, i) => h('li', {}, i === view.at ? trainer(l)
      : h('button', { class: 'line', type: 'button', onclick: () => selectLine(i) }, h('span', { lang: tagOf(l) }, l.text), pill(record.items[itemId(song.id, l.text)])))))];
  put(app, head, saved ? null : h('p', { class: 'notice', role: 'alert' }, t('storageFull')), body, footnote(), h('div', { id: 'transport' }));
  drawTransport();
}

function drawTransport() {
  const box = document.getElementById('transport');
  if (!box || view.name !== 'song') return;
  if (view.audioError) {
    box.className = 'transport transport-error';
    put(box, h('p', { role: 'alert' }, t('audioError')), h('button', { class: 'btn', onclick: () => openSong(view.song, currentLine()?.text) }, t('reload')));
    return;
  }
  if (!currentLine()) { box.className = ''; put(box); return; }
  const playing = !audio.paused, focus = box.contains(document.activeElement) ? document.activeElement.dataset.id : null;
  const step = (id, d) => h('button', { class: 'btn-icon', type: 'button', 'data-id': id, 'aria-label': t(id), disabled: !view.lines[view.at + d], onclick: () => selectLine(view.at + d) }, icon(id));
  box.className = 'transport';
  put(box, step('prev', -1),
    h('button', { class: 'btn btn-primary btn-play', type: 'button', 'data-id': 'play', onclick: () => (audio.paused ? loop.play() : loop.pause()) }, icon(playing ? 'pause' : 'play'), t(playing ? 'pause' : 'play')),
    step('next', 1),
    h('select', { 'data-id': 'speed', 'aria-label': t('speed'), onchange: (e) => { prefs.speed = Number(e.target.value); for (const x of [audio, voice.audio]) x.playbackRate = x.defaultPlaybackRate = prefs.speed; savePrefs(); } },
      [1, 0.85, 0.7, 0.5].map((s) => h('option', { value: s, selected: s === prefs.speed }, `${s}×`))));
  if (focus) box.querySelector(`[data-id="${focus}"]`)?.focus();
}

// ---------------------------------------------------------------- the trainer
const HELP = ['all', 'kana', 'bare'];
const helpOf = (line) => (prefs.help === 'auto' ? HELP[core.helpLevel(record.items[itemId(view.song.id, line.text)])] : prefs.help);

function trainer(line) {
  const lang = langOf(line), ja = lang === 'ja', tag = tagOf(line), help = ja ? helpOf(line) : 'bare';
  const words = splitWords(spansOf(line), lang), romaji = ja ? romajiOf(words) : [];
  const item = record.items[currentId()];
  const word = (s, i) => {
    if (!s.chosen && !s.word) return h('span', { class: 'gap' }, s.surface);
    const kana = s.chosen ?? s.surface;
    return h('button', { class: 'word', type: 'button', 'aria-pressed': String(view.word === i), onclick: () => { view.word = view.word === i ? null : i; render(); } },
      ja ? h('span', { class: 'kana' }, s.chosen && (help === 'all' || help === 'kana') ? kana : ' ') : null,
      h('span', { class: 'surface' }, help === 'only' ? hiragana(kana) : s.surface),
      help === 'all' ? h('span', { class: 'romaji', lang: 'ja-Latn' }, romaji[i]) : null);
  };
  return h('div', { class: 'trainer' },
    h('p', { class: 'big', lang: tag }, words.map(word)),
    view.word != null && words[view.word] ? wordPanel(words[view.word], ja) : null,
    meaningBox(line.text),
    gatePanel(line, tag, item),
    h('section', { id: 'take', class: 'aside' }, takePanel()),
    h('section', { id: 'voices', class: 'aside' }, voicesPanel(line)),
    h('div', { class: 'settings' },
      ja ? h('label', {}, t('show'), h('select', { onchange: (e) => { prefs.help = e.target.value; savePrefs(); render(); } },
        ['auto', 'all', 'kana', 'only', 'bare'].map((v) => h('option', { value: v, selected: v === prefs.help }, t(v))))) : null,
      h('label', {}, t('language'), h('select', { onchange: (e) => { prefs.tags[`${view.song.id}:${line.lang}`] = e.target.value; savePrefs(); view.word = null; view.result = null; render(); } },
        LANGS.map(([v, name]) => h('option', { value: v, selected: v === tag }, name)))),
      h('div', { class: 'timing' }, h('span', {}, t('timing')), h('div', { class: 'timing-line' }, nudge(-0.5), nudge(-0.1), h('output', { class: 'num' }, t('seconds', signed(loop.offset))), nudge(0.1), nudge(0.5)))));
}

const signed = (n) => (n > 0 ? '+' : n < 0 ? '−' : '') + Math.abs(n).toFixed(1);
const nudge = (d) => h('button', { class: 'btn num', type: 'button', 'aria-label': `${t(d < 0 ? 'earlier' : 'later')} ${t('seconds', Math.abs(d))}`, onclick: () => {
  loop.offset = Math.round((loop.offset + d) * 10) / 10;
  prefs.offsets[view.song.id] = loop.offset; savePrefs(); render(); loop.restart();
} }, signed(d));

function wordPanel(s, ja) {
  return h('div', { class: 'word-panel' },
    ja && s.variants.length ? h('fieldset', {}, h('legend', {}, t('readings')),
      s.variants.length > 1 ? h('p', { class: 'muted' }, t('readingsNote')) : null,
      h('div', { class: 'choices' }, s.variants.map((v) => h('label', { class: 'choice' },
        h('input', { type: 'radio', name: 'reading', checked: v === s.chosen, onchange: () => { setRecord(core.pin(record, s.surface, v, Date.now())); render(); } }), h('span', { lang: 'ja' }, v))))) : null,
    h('a', { class: 'link', href: dictionary(s.surface, ja), target: '_blank', rel: 'noopener' }, t('dictionary')));
}

/** One word out of context is where machine translation goes wrong, so a word's meaning comes from a dictionary. */
const dictionary = (word, ja) => (ja ? 'https://jisho.org/search/' : 'https://en.wiktionary.org/wiki/') + encodeURIComponent(ja ? word : word.toLowerCase());

/** The line's meaning is asked for, never shown first: the sound should come before the translation. */
function meaningBox(text) {
  const key = `${uiLang()}:${text}`, known = glosses.get(key);
  if (known?.loading) return h('div', { class: 'meaning', 'aria-busy': 'true' }, h('div', { class: 'skeleton skeleton-text' }));
  if (known?.text && view.meaning === text) return h('div', { class: 'meaning' }, h('p', {}, known.text), h('p', { class: 'fine' }, t('machine')));
  return h('div', { class: 'meaning' }, known?.failed ? h('p', { class: 'muted', role: 'alert' }, t('noMeaning')) : null,
    h('button', { class: 'link', type: 'button', onclick: () => { view.meaning = text; if (known?.text) render(); else gloss(key, text); } }, t('lineMeaning')));
}

async function gloss(key, text) {
  const zh = uiLang() === 'zh';
  glosses.set(key, { loading: true });
  render();
  try {
    const [{ text: said }, ...dict] = await Promise.all([api('/api/gloss', { text, to: zh ? 'zh-Hant' : 'en' }), ...(zh ? ['s2t-char', 's2t-phrase'].map(vendorJson) : [])]);
    glosses.set(key, { text: zh ? toTraditional(said, ...dict) : said });
  } catch { glosses.set(key, { failed: true }); }
  if (view.name === 'song') render();
}

// ---------------------------------------------------------------- the same line in other voices
const VOICES = 6;
async function findVoices(line) {
  const { song } = view, at = view.voices = { status: 'loading' };
  drawVoices();
  try {
    const lang = langOf(line), kana = (x) => kanaOf(readLine(x, lang, tables, record.pins));
    const asked = await Promise.allSettled(SOURCES.map((from) => searchIn(from, song.title.replace(/[(（].*$/, '').trim() || song.title)));
    if (asked.every((a) => a.status === 'rejected')) throw asked[0].reason;
    const songs = asked.flatMap((a) => a.value ?? []);
    let answered = 0;
    const others = otherVersions(song, songs).slice(0, VOICES);
    const found = await Promise.all(others.map(async (v) => {
      const data = await api(`/api/song?id=${v.id}`).catch(() => null);
      if (data) answered++;
      const same = data && sameLine(line.text, songLines(data.lrc, v.seconds || data.seconds), kana);
      return same && { artist: v.artist, title: v.title, line: same, links: [data.audio, data.backup] };
    }));
    if (others.length && !answered) throw new Error('no version answered');
    Object.assign(at, { status: 'done', at: -1, list: found.filter(Boolean) });
  } catch (e) { console.warn('other voices:', e); at.status = 'error'; }
  if (view.voices === at) drawVoices();
}

function playVoice(i) {
  const { voices } = view, v = voices.list[i];
  if (voices.at === i && !voice.audio.paused) { voice.pause(); return; }
  if (voices.at !== i) { voices.at = i; voice.load([...v.links]); voice.select(v.line); voice.audio.playbackRate = voice.audio.defaultPlaybackRate = prefs.speed; }
  voice.restart();
}

function drawVoices() {
  const box = document.getElementById('voices');
  if (!box || !currentLine()) return;
  const focus = box.contains(document.activeElement) ? document.activeElement.dataset.voice : null;
  put(box, voicesPanel(currentLine()));
  if (focus) box.querySelector(`[data-voice="${focus}"]`)?.focus();
}

function voicesPanel(line) {
  const { voices: vs } = view, ask = (label) => h('button', { class: 'btn', type: 'button', onclick: () => findVoices(line) }, t(label));
  if (!vs) return ask('voices');
  const head = h('h2', {}, t('voices'));
  if (vs.status === 'loading') return [head, skeleton(3, 'skeleton-row')];
  if (vs.status === 'error') return [head, h('p', { class: 'notice', role: 'alert' }, t('voicesFail')), ask('retry')];
  if (!vs.list.length) return [head, h('p', { class: 'muted', role: 'status' }, t('voicesNone'))];
  return [head, h('p', { class: 'muted' }, t('voicesNote')), h('ul', { class: 'rows' }, vs.list.map((v, i) => {
    const on = vs.at === i && !voice.audio.paused;
    return h('li', {}, h('button', { class: `row voice${on ? ' on' : ''}`, type: 'button', 'data-voice': i, 'aria-label': t(on ? 'pauseVoice' : 'playVoice', v.artist), onclick: () => playVoice(i) },
      icon(on ? 'pause' : 'play'), h('span', { class: 'row-text' }, h('strong', {}, v.artist), h('span', { class: 'muted' }, v.failed ? t('voiceFail') : v.title))));
  }))];
}

// ---------------------------------------------------------------- singing it back: the ear compares, no score
let take = null; // { live } while recording, { url } after
function dropTake() {
  take?.live?.abort(); mine.pause();
  if (take?.url) { mine.removeAttribute('src'); URL.revokeObjectURL(take.url); }
  take = null;
}
const drawTake = () => { const box = document.getElementById('take'); if (box) { const had = box.contains(document.activeElement); put(box, takePanel()); if (had) box.querySelector('.btn')?.focus(); } };

async function sing() {
  if (take?.live) { take.live.stop(); return; }
  dropTake(); stopListening(); loop.pause(); voice.pause();
  const now = take = { live: recordTake() };
  render();
  try {
    const url = await now.live.done;
    if (take !== now) { URL.revokeObjectURL(url); return; }
    take = { url }; mine.src = url;
  } catch (e) {
    if (take !== now) return;
    take = { error: e.name === 'NotAllowedError' ? 'micDenied' : e.name === 'AbortError' ? null : 'takeFail' };
  }
  drawTake();
}

/** Real singer first, then the learner, once each. */
const compare = () => { mine.currentTime = 0; loop.playOnce(() => mine.play().catch(() => { take = { error: 'takeFail' }; drawTake(); })); };

function takePanel() {
  if (!canRecord) return null;
  const live = Boolean(take?.live);
  return [h('h2', {}, t('takeTitle')), h('p', { class: 'muted' }, t('takeNote')),
    h('div', { class: 'account-line' }, h('button', { class: `btn btn-take${live ? ' live' : ''}`, type: 'button', onclick: sing }, icon(live ? 'stop' : 'mic'), t(live ? 'takeStop' : take?.url ? 'takeAgain' : 'take')),
      take?.url ? h('button', { class: 'btn', type: 'button', onclick: compare }, icon('play'), t('compare')) : null),
    take?.error ? h('p', { class: 'notice', role: 'alert' }, t(take.error)) : null,
    h('p', { class: 'fine' }, t('takePrivate'))];
}

// ---------------------------------------------------------------- the Dictation Gate
function stopListening() { const s = session; session = null; s?.abort(); }

const MIC_ERROR = { 'not-allowed': 'micDenied', 'service-not-allowed': 'micDenied', 'no-speech': 'micNone', aborted: 'micNone' };
async function sayLine(line, tag) {
  if (session) { session.stop(); return; } // done speaking: the recogniser answers with what it has
  loop.pause(); voice.pause(); dropTake(); // one microphone, one user of it
  let ours;
  try {
    ours = session = listen(tag);
    render();
    const said = await ours.heard;
    if (session !== ours) return;
    session = null;
    submit(line, said, 'mic');
  } catch (e) {
    if (ours && session !== ours) return;
    session = null;
    globalThis.DA?.track('voice_error', { lang: langOf(line), reason: String(e.message).slice(0, 40) });
    view.result = { error: MIC_ERROR[e.message] ?? 'micFail' };
    render();
    announce(t(view.result.error));
  }
}

function submit(line, transcripts, source) {
  const id = currentId(), before = record.items[id], now = Date.now();
  const spans = spansOf(line), lang = langOf(line), engine = (x) => readLine(x, lang, tables, record.pins);
  const best = transcripts.map((text) => ({ text, ...judge(spans, text, engine) })).sort((a, b) => b.score - a.score)[0];
  const { record: next, event } = core.attempt(record, id, best.passed, PASS_STREAK, now);
  setRecord(next);
  // What PASS_SCORE is tuned from: how real attempts score, by language and source. Never what was said.
  globalThis.DA?.track('voice_check', { lang, source, score: Math.round(best.score * 20) / 20, passed: best.passed });
  const first = event === 'recalled' && before.firstPassMs === null;
  view.result = { ...best, event, kept: event === 'recalled' && !core.isDue(before, now), first };
  if (event === 'recalled') globalThis.DA?.track('line_recalled', { lang, first_time: first, listen_minutes: Math.round(next.items[id].firstPassMs / 6e4) });
  render();
  announce(document.querySelector('.result').innerText);
}

// Outside the redrawn page: a screen reader reads a live region only when the region itself stays.
const announce = (text) => { document.getElementById('said').textContent = text; };

function gatePanel(line, tag, item) {
  const r = view.result, streak = r?.event === 'recalled' ? PASS_STREAK : item?.streak ?? 0;
  const field = h('input', { id: 'typed', 'data-line': view.at, type: 'text', lang: tag, autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', maxlength: 300 });
  return h('section', { class: 'gate' },
    h('div', { class: 'gate-head' }, h('h2', {}, t('sayTitle')),
      h('span', { class: 'streak', role: 'img', 'aria-label': `${streak} / ${PASS_STREAK}` }, Array.from({ length: PASS_STREAK }, (_, i) => h('span', { class: i < streak ? 'dot on' : 'dot' }, i < streak ? icon('check') : null)))),
    h('p', { class: 'muted' }, t('sayNote')),
    canListen ? h('button', { class: `btn btn-say${session ? ' live' : ''}`, type: 'button', onclick: () => sayLine(line, tag) }, icon(session ? 'stop' : 'mic'), session ? `${t('listening')} · ${t('stop')}` : t('say'))
      : h('p', { class: 'muted' }, t('micMissing')),
    h('div', { class: 'result' }, r ? resultOf(r, item) : null),
    h('form', { class: 'typed', onsubmit: (e) => { e.preventDefault(); if (field.value.trim()) submit(line, [field.value], 'typed'); else field.focus(); } },
      h('label', { for: 'typed' }, t('typed')), h('div', { class: 'search-line' }, field, h('button', { class: 'btn', type: 'submit' }, t('check')))),
    canListen ? h('p', { class: 'fine' }, t('voiceNote')) : null,
    item?.card.reps > 0 && core.isDue(item, Date.now()) ? h('button', { class: 'link', type: 'button', onclick: () => { setRecord(core.forget(record, currentId(), Date.now())); view.result = { forgot: true }; render(); } }, t('forget')) : null);
}

function resultOf(r, item) {
  if (r.error) return h('p', { class: 'notice' }, t(r.error));
  if (r.forgot) return h('p', {}, t('forgot'));
  const said = { miss: () => t('miss'), pass: () => t('pass'), recalled: () => `${t(r.kept ? 'kept' : 'recalled')} ${day(item.card.due)}` }[r.event]();
  return [h('p', { class: `verdict verdict-${r.event}` }, icon(r.event === 'miss' ? 'ring' : 'check'), said),
    r.first ? h('p', { class: 'muted' }, t('minutes', Math.max(1, Math.round(item.firstPassMs / 6e4)))) : null,
    h('p', { class: 'morae' }, r.units.map((u) => (u.ok ? h('span', {}, u.text) : h('mark', {}, u.text)))),
    h('p', { class: 'muted' }, t('heard') + r.text)];
}

// ---------------------------------------------------------------- routing and drawing
const focusable = () => [...app.querySelectorAll('a[href],button,input,select')];
function render() {
  const old = document.getElementById('typed'), named = document.activeElement?.dataset?.id;
  // A redraw replaces the elements; keyboard focus goes back to the control in the same place.
  const at = focusable().indexOf(document.activeElement), tag = document.activeElement?.tagName;
  if (view.name === 'home') drawHome(); else drawSong();
  const same = named ? app.querySelector(`[data-id="${named}"]`) : at >= 0 ? focusable()[at] : null;
  if (same?.tagName === tag) same.focus({ preventScroll: true });
  const again = document.getElementById('typed');
  if (again && old?.dataset.line === again.dataset.line && !view.result) again.value = old.value;
}

function route() {
  const p = new URLSearchParams(location.search), id = p.get('song');
  stopListening();
  if (/^(\d{1,15}|qq:[0-9A-Za-z]{10,20})$/.test(id ?? '')) {
    openSong({ id, title: p.get('t') ?? '', artist: p.get('a') ?? '', seconds: Number(p.get('d')) || 0 }, p.get('line'));
    return;
  }
  loop.pause(); voice.pause(); dropTake();
  view = view.home ?? (view.name === 'home' ? view : { name: 'home', query: '', results: null, status: 'idle' });
  render();
}

audio.playbackRate = audio.defaultPlaybackRate = prefs.speed;
let store = null;
try { store = localStorage; } catch { /* storage is blocked */ }
const sync = store && new LearnerSync({ storage: store, get: () => record, set: (r) => { record = r; write(core.STORE_KEY, r); redrawHome(); }, onState: drawAccount });
document.addEventListener('visibilitychange', () => sync?.sync()); // away: save what is waiting; back: take what is new
sync?.start();
addEventListener('popstate', route);
new MutationObserver(render).observe(document.documentElement, { attributes: true, attributeFilter: ['lang'] });
if (globalThis.DA) {
  DA.init({ game: 'openlanguage', type: 'app', version: 'learn-v1' });
  DA.track('pageview', { page: location.pathname });
}
route();
