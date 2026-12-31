// Text → what the learner sees and says: reading spans, kana, romaji, and the song's lines.
// The dictionary engine is OpenMusic's (app/vendor/furigana.js). This file adds what a learner needs on top.
import { annotateLine, isKanji } from './vendor/furigana.js';
import { dominantScript, parseLRC, reorderPairs, splitParenLines, sungEndAt } from './vendor/lrc.js';
import { toHiragana, toRomaji } from './vendor/wanakana.js';

/** Reading spans of one line. `pins` = the learner's own choice per written word; it always wins. */
export function readLine(text, lang, tables, pins = {}) {
  if (lang !== 'ja' || !tables) return [{ surface: text, variants: [] }];
  return annotateLine(text, tables)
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
  const all = splitParenLines(reorderPairs(parseLRC(lrc))).filter((l) => !CREDIT.test(l.text));
  const main = [];
  for (const l of all) {
    if (main.length && main[main.length - 1].time === l.time) continue; // a translation shares its line's time
    main.push(l);
  }
  return main.map((l, i) => ({ i, text: l.text, start: l.time, end: sungEndAt(main, i, durationSec) }))
    .filter((l) => l.end > l.start);
}
