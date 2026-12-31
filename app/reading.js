// Text → what the learner sees and says: reading spans, kana, romaji, and the song's lines.
// The dictionary engine is OpenMusic's (app/vendor/furigana.js). This file adds what a learner needs on top.
import { annotateLine, isKanji } from './vendor/furigana.js';
import { dominantScript, parseLRC, reorderPairs, splitParenLines, sungEndAt } from './vendor/lrc.js';
import { toHiragana, toRomaji } from './vendor/wanakana.js';

const PARTICLES = new Set('はがをにへともやかの');
// Godan verb endings: the dictionary kana → the kana the verb can show instead.
const GODAN = { う: 'わいえおっ', く: 'かきけこい', ぐ: 'がぎげごい', す: 'さしせそ', つ: 'たちてとっ', ぬ: 'なにねのん', ぶ: 'ばびべぼん', む: 'まみめもん', る: 'らりれろっ' };
// Dictionary entries whose first reading is the rare one in songs.
const COMMON = { 居る: 'いる', 抱く: 'だく' };
// 来る is irregular: its stem changes with what follows.
const KURU = [['たてまちり', 'き'], ['ならいよさ', 'こ'], ['るれ', 'く']];

/** What can follow the kanji when a word ending in `oku` is inflected. */
function inflections(oku) {
  const base = oku.slice(0, -1), last = oku.slice(-1);
  const out = [oku, ...[...(GODAN[last] ?? '')].map((k) => base + k)];
  if (oku === 'する') out.push('し', 'さ', 'せ');
  if (last === 'る') out.push(...(base ? [base] : 'たてなまよさら')); // 食べる → 食べ, 見る → 見た
  if (last === 'い') out.push(...[...'かくけさ'].map((k) => base + k)); // 高い → 高く
  return out;
}

/** A lone kana that is also a particle belongs to the verb only when a verb ending comes after it: 届か|ない. */
const isEnding = (k, after) => !PARTICLES.has(k) || (k === 'か' ? /^[なれせずぬさっ]/ : /^う/).test(after);

/** Every word written `kanji` + kana that the kana after it allow, the longest match only. */
function candidates(kanji, kana, tables) {
  if (kanji === '来') {
    const [, stem] = KURU.find(([next]) => next.includes(kana[0])) ?? [];
    return stem ? [{ k: kana[0], first: true, reading: stem + kana[0] }] : [];
  }
  const forms = [];
  for (const [stem, oku] of tables.kanji.get(kanji)?.kun ?? []) {
    const word = COMMON[kanji + oku] ?? tables.words.get(kanji + oku);
    if (oku) forms.push({ stem, oku, first: word === stem + oku });
  }
  const suru = tables.words.get(kanji + 'する');
  if (suru) forms.push({ stem: suru.slice(0, -2), oku: 'する', first: true });
  let best = [];
  for (const { stem, oku, first } of forms) for (const k of inflections(oku)) {
    if (!kana.startsWith(k) || !isEnding(k, kana.slice(k.length))) continue;
    if (best.length && k.length < best[0].k.length) continue;
    if (best.length && k.length > best[0].k.length) best = [];
    best.push({ k, first, reading: stem + k });
  }
  return best.sort((a, b) => b.first - a.first);
}

/**
 * The engine looks words up by their dictionary form, so an inflected verb can come out with the wrong
 * reading: 想い → そうい, 愛して → いとして, 探して → さぐして. Where the kana after a kanji are an inflection
 * of a word the engine did not pick, that word's reading comes first. The engine's own stays in the list.
 */
function inflect(spans, tables) {
  const out = [];
  for (let i = 0; i < spans.length; i++) {
    const s = spans[i], [kanji, ...tail] = [...s.surface];
    const plain = spans[i + 1]?.variants.length === 0 && !spans[i + 1].estimated ? spans[i + 1].surface : '';
    const kana = tail.join('') + plain;
    const settled = !s.chosen || !kana || tail.some(isKanji) || (tail.length && tables.words.has(s.surface) && !COMMON[s.surface]);
    const best = settled ? [] : candidates(kanji, kana, tables);
    const said = (s.chosen ?? '') + plain;
    if (!best.length || best.some((c) => said.startsWith(c.reading) && c.first >= best[0].first)) { out.push(s); continue; }
    const { k } = best[0], rest = kana.slice(k.length);
    const engine = said.endsWith(rest) ? [said.slice(0, said.length - rest.length)] : [];
    out.push({ surface: kanji + k, chosen: best[0].reading, variants: [...new Set([...best.map((c) => c.reading), ...engine])] });
    if (rest) out.push({ surface: rest, variants: [] });
    if (plain) i++;
  }
  return out;
}

/** Reading spans of one line. `pins` = the learner's own choice per written word; it always wins. */
export function readLine(text, lang, tables, pins = {}) {
  if (lang !== 'ja' || !tables) return [{ surface: text, variants: [] }];
  return inflect(annotateLine(text, tables), tables)
    .map((s) => (pins[s.surface] && s.variants.includes(pins[s.surface]) ? { ...s, chosen: pins[s.surface] } : s));
}

export const hiragana = (s) => toHiragana(s, { passRomaji: true });
export const kanaOf = (spans) => spans.map((s) => s.chosen ?? s.surface).join('');

/** Splits the runs the engine left plain (kana, or a whole line in another language) into words to tap. */
export function splitWords(spans, lang) {
  const seg = new Intl.Segmenter(lang, { granularity: 'word' });
  return spans.flatMap((s) => (s.chosen ? [s] : [...seg.segment(s.surface)].map((w) => ({ surface: w.segment, variants: [], word: w.isWordLike }))));
}

/** Romaji per span. は and へ as particles are said wa and e; を is always o. */
export function romajiOf(spans) {
  return spans.map((s, i) => {
    if (s.chosen) return toRomaji(s.chosen);
    if (s.surface === 'は') return 'wa';
    if (s.surface === 'へ') return 'e';
    let kana = s.surface;
    const afterWord = i > 0 && isKanji([...spans[i - 1].surface][0]);
    if (afterWord) kana = kana.replace(/^は/, 'わ').replace(/^へ(?=$|[^ぁ-ゖ])/, 'え');
    kana = kana.replace(/(に|で|と|の)は(?=$|[^ぁ-ゖー])/g, '$1わ').replace(/を/g, 'お');
    return toRomaji(kana);
  });
}

// Some Netease lyrics write [00:15:33] for [00:15.33]; the shared parser drops every such line.
const dotStamps = (lrc) => lrc.replace(/^((?:\s*\[\d{1,2}:\d{1,2})):(\d{1,3}\])/gm, '$1.$2');

const CREDIT = /^\s*(作词|作詞|作曲|编曲|編曲|词|曲|制作人|製作人|混音|母带|母帶|和声|和聲|录音|錄音|监制|監製|出品|发行|發行|吉他|贝斯|鼓|键盘|Lyrics?|Music|Compos\w*|Arrang\w*|Produc\w*|Mix\w*|Master\w*|Vocals?|Guitar|Bass|Drums?|OP|SP)[^:：]{0,24}[:：]/i;

/** The song's language, judged on the whole song: a kanji-only line of a Japanese song is Japanese. */
export function songLang(lines) {
  const n = { kana: 0, hangul: 0, han: 0, latin: 0 };
  for (const l of lines) { const s = dominantScript(l.text); if (s in n) n[s]++; }
  if (n.kana > lines.length * 0.15) return 'ja';
  if (n.hangul > lines.length * 0.15) return 'ko';
  return n.han >= n.latin && n.han ? 'zh' : 'en';
}

/**
 * The language of one line. Songs mix: a long line of kanji with no kana in a Japanese song is Chinese,
 * and reading it as Japanese would teach nonsense. Short ones (東京, 一期一会) stay Japanese.
 */
export function lineLang(text, song) {
  const script = dominantScript(text);
  if (script === 'kana') return 'ja';
  if (script === 'hangul') return 'ko';
  if (script === 'han') return song === 'ja' && [...text].filter(isKanji).length <= 4 ? 'ja' : 'zh';
  return script === 'latin' && ['ja', 'ko', 'zh'].includes(song) ? 'en' : song;
}

/** LRC text → the lines a learner trains on: { i, text, start, end }. Credits and tagged-on translations are left out. */
export function songLines(lrc, durationSec = 0) {
  const all = splitParenLines(reorderPairs(parseLRC(dotStamps(lrc)))).filter((l) => !CREDIT.test(l.text));
  const main = [];
  for (const l of all) {
    if (main.length && main[main.length - 1].time === l.time) continue; // a translation shares its line's time
    main.push(l);
  }
  return main.map((l, i) => ({ i, text: l.text, start: l.time, end: sungEndAt(main, i, durationSec) }))
    .filter((l) => l.end > l.start);
}
