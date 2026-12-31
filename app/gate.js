// The Dictation Gate (founder, 2026-11-21): dictation is the exam. The learner says the line, a speech
// recogniser writes down what it heard, and this file compares that with the line, sound by sound.
// Passing is measured on stable renders, never on one lucky attempt.
import { hiragana, kanaOf } from './reading.js';

export const PASS_SCORE = 0.85;
export const PASS_STREAK = 3;
const MAX_CELLS = 40_000;

/** The units a line is judged on: morae for kana, words for Latin text, characters for the rest. */
export function units(text) {
  const clean = hiragana(String(text).normalize('NFKC').toLowerCase());
  return clean.match(/[ぁ-ゖ][ぁぃぅぇぉゃゅょゎ]?|ー|[\p{Script=Latin}\p{N}]+(?:['’][\p{Script=Latin}]+)*|\p{L}\p{M}*/gu) ?? [];
}

/** Wagner–Fischer with a backtrace: which target units were heard, and how close the whole is (0..1). */
export function align(target, heard) {
  const n = target.length, h = heard.slice(0, Math.floor(MAX_CELLS / (n + 1))), m = h.length;
  const d = Array.from({ length: n + 1 }, (_, i) => [i, ...Array(m).fill(0)]);
  for (let j = 1; j <= m; j++) d[0][j] = j;
  for (let i = 1; i <= n; i++) for (let j = 1; j <= m; j++) {
    d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (target[i - 1] === h[j - 1] ? 0 : 1));
  }
  const hit = Array(n).fill(false);
  for (let i = n, j = m; i > 0 && j > 0;) {
    if (target[i - 1] === h[j - 1] && d[i][j] === d[i - 1][j - 1]) { hit[i - 1] = true; i--; j--; }
    else if (d[i][j] === d[i - 1][j - 1] + 1) { i--; j--; }
    else if (d[i][j] === d[i - 1][j] + 1) i--;
    else j--;
  }
  return { hit, score: n ? Math.max(0, 1 - d[n][m] / Math.max(n, m)) : 0 };
}

/**
 * Judge one attempt. `spans` = the line's reading spans; `read(text)` = the same reading engine, used on
 * the transcript, so 思い heard for 想い is the same sound. A singer may use another reading of a word,
 * so each listed reading is tried and the best one counts.
 */
export function judge(spans, transcript, read) {
  const heard = units(kanaOf(read(transcript)));
  let picked = spans.map((s) => s.chosen ?? s.surface);
  let best = null;
  const attempt = (words) => { const u = units(words.join('')); return { units: u, ...align(u, heard) }; };
  best = attempt(picked);
  spans.forEach((s, i) => {
    for (const v of s.variants) {
      if (best.score === 1 || v === picked[i]) continue;
      const words = picked.with(i, v), a = attempt(words);
      if (a.score > best.score) { best = a; picked = words; }
    }
  });
  return { score: best.score, passed: best.score >= PASS_SCORE, units: best.units.map((u, i) => ({ text: u, ok: best.hit[i] })) };
}
