import * as core from './core.js';
import { judge, PASS_STREAK } from './gate.js';
import { canListen, listen } from './listen.js';
import { LineLoop } from './loop.js';
import { hiragana, lineLang, readLine, romajiOf, songLang, songLines, splitWords } from './reading.js';
import { DEFAULT_TAG, LANGS, STR } from './strings.js';
import { toTraditional } from './trad.js';
import { loadTables } from './vendor/furigana.js';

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
const setRecord = (r) => { record = r; write(core.STORE_KEY, r); };
const savePrefs = () => write(PREFS_KEY, prefs);
// Another tab learned or changed something: take it, never overwrite it with this tab's older copy.
addEventListener('storage', (e) => {
  if (e.key === PREFS_KEY) Object.assign(prefs, readPrefs());
  if (e.key !== core.STORE_KEY) return;
  record = core.parseRecord(e.newValue);
  if (view.name === 'home' && document.activeElement?.id !== 'q') render(); // a redraw would break an input method mid-word
});

let view = { name: 'home', query: '', results: null, status: 'idle' };
let tables = null;
const glosses = new Map();
let session = null; // the microphone, while it listens

const uiLang = () => (document.documentElement.lang === 'zh-Hant' ? 'zh' : 'en');
const t = (k, ...a) => { const s = STR[uiLang()][k]; return typeof s === 'function' ? s(...a) : s; };
const day = (d) => new Intl.DateTimeFormat(uiLang() === 'zh' ? 'zh-HK' : 'en', { month: 'short', day: 'numeric', weekday: 'short' }).format(d);
const itemId = (songId, text) => `netease:${songId}:${text}`;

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
const loop = new LineLoop(audio, {
  onState: (playing) => {
    if (playing && session) { stopListening(); render(); } // the singer must never answer for the learner
    else drawTransport();
  },
  onHeard: (ms) => { const id = view.name === 'song' && currentId(); if (id && record.items[id]) setRecord(core.addTime(record, id, ms)); },
  onError: () => { if (view.name === 'song') { view.audioError = true; drawTransport(); } },
});

// ---------------------------------------------------------------- home: search, due, learned
let searchRun = 0;
async function search(q) {
  const run = ++searchRun;
  const home = Object.assign(view, { query: q, status: 'loading', results: null });
  drawResults();
  let next;
  try { next = { status: 'done', results: (await api(`/api/search?q=${encodeURIComponent(q)}`)).songs }; } catch { next = { status: 'error', results: null }; }
  if (run !== searchRun) return;
  Object.assign(home, next); // kept for Back, even when a song is open by now
  if (view === home) drawResults();
}

const songRow = (s) => h('li', {}, h('a', { class: 'row', href: songUrl(s), onclick: (e) => go(e, s) },
  s.cover ? h('img', { src: s.cover, alt: '', width: 48, height: 48, loading: 'lazy', referrerpolicy: 'no-referrer', onerror: (e) => e.target.remove() }) : null,
  h('span', { class: 'row-text' }, h('strong', {}, s.title), h('span', { class: 'muted' }, s.artist)),
  s.seconds ? h('span', { class: 'muted num' }, `${Math.floor(s.seconds / 60)}:${String(Math.floor(s.seconds % 60)).padStart(2, '0')}`) : null));

function drawResults() {
  const box = document.getElementById('results');
  if (!box) return;
  box.setAttribute('aria-busy', String(view.status === 'loading'));
  if (view.status === 'idle') put(box, h('h2', {}, t('start')), h('ul', { class: 'rows' }, songRow({ ...FOUNDING })));
  else if (view.status === 'loading') put(box, h('h2', {}, t('results')), skeleton(5, 'skeleton-row'));
  else if (view.status === 'error') put(box, h('p', { class: 'notice', role: 'alert' }, t('offline')), h('button', { class: 'btn', onclick: (e) => busy(e.currentTarget, () => search(view.query)) }, t('retry')));
  else if (!view.results.length) put(box, h('p', { class: 'notice' }, t('noResults')));
  else put(box, h('h2', {}, t('results')), h('ul', { class: 'rows' }, view.results.map(songRow)));
}

const lineRow = (it) => h('li', {}, h('a', { class: 'row', href: songUrl(it.data, it.data.text), onclick: (e) => go(e, it.data, it.data.text) },
  h('span', { class: 'row-text' }, h('strong', { lang: it.data.tag }, it.data.text), h('span', { class: 'muted' }, it.data.title)), pill(it)));

function drawHome() {
  const now = Date.now(), due = core.dueItems(record, now);
  const known = Object.entries(record.items).map(([id, it]) => ({ id, ...it })).filter((it) => it.card.reps > 0 && !core.isDue(it, now));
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
    footnote());
  drawResults();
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
  stopListening();
  loop.select(line); // first: it books the time heard so far on the line being left
  Object.assign(view, { at, word: null, result: null, meaning: null });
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
    h('select', { 'data-id': 'speed', 'aria-label': t('speed'), onchange: (e) => { prefs.speed = Number(e.target.value); audio.playbackRate = audio.defaultPlaybackRate = prefs.speed; savePrefs(); } },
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

// ---------------------------------------------------------------- the Dictation Gate
function stopListening() { const s = session; session = null; s?.abort(); }

const MIC_ERROR = { 'not-allowed': 'micDenied', 'service-not-allowed': 'micDenied', 'no-speech': 'micNone', aborted: 'micNone' };
async function sayLine(line, tag) {
  if (session) { session.stop(); return; } // done speaking: the recogniser answers with what it has
  loop.pause();
  let mine;
  try {
    mine = session = listen(tag);
    render();
    const heard = await mine.heard;
    if (session !== mine) return;
    session = null;
    submit(line, heard);
  } catch (e) {
    if (mine && session !== mine) return;
    session = null;
    view.result = { error: MIC_ERROR[e.message] ?? 'micFail' };
    render();
    announce(t(view.result.error));
  }
}

function submit(line, transcripts) {
  const id = currentId(), before = record.items[id], now = Date.now();
  const spans = spansOf(line), lang = langOf(line), engine = (x) => readLine(x, lang, tables, record.pins);
  const best = transcripts.map((text) => ({ text, ...judge(spans, text, engine) })).sort((a, b) => b.score - a.score)[0];
  const { record: next, event } = core.attempt(record, id, best.passed, PASS_STREAK, now);
  setRecord(next);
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
    h('form', { class: 'typed', onsubmit: (e) => { e.preventDefault(); if (field.value.trim()) submit(line, [field.value]); else field.focus(); } },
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
  if (/^\d{1,15}$/.test(id ?? '')) {
    openSong({ id, title: p.get('t') ?? '', artist: p.get('a') ?? '', seconds: Number(p.get('d')) || 0 }, p.get('line'));
    return;
  }
  loop.pause();
  view = view.home ?? (view.name === 'home' ? view : { name: 'home', query: '', results: null, status: 'idle' });
  render();
}

audio.playbackRate = audio.defaultPlaybackRate = prefs.speed;
addEventListener('popstate', route);
new MutationObserver(render).observe(document.documentElement, { attributes: true, attributeFilter: ['lang'] });
if (globalThis.DA) {
  DA.init({ game: 'openlanguage', type: 'app', version: 'learn-v1' });
  DA.track('pageview', { page: location.pathname });
}
route();
