// The same line in other voices. Hearing one sound from several speakers is what teaches the sound itself, not one
// singer's habit (high variability phonetic training: Logan, Lively & Pisoni 1991). No page and no network in here.
import { align, units } from './gate.js';
import { NO_VOICE, plainTitle } from './titles.js';

const SAME_LINE = 0.8;
// The page promises human voices only.
const SYNTH = /初音ミク|初音未来|hatsune|miku|鏡音|镜音|kagamine|巡音|megurine|重音テト|kasane teto|可不|\bkafu\b|結月ゆかり|洛天依|言和|\bgumi\b|\bia\b|\bflower\b|歌愛ユキ|vocaloid|\bv4c\b|ボカロ/i;

/** Search results that are the same song by someone else, one per singer, sung ones only. */
export function otherVersions(song, rows) {
  const title = plainTitle(song.title), seen = new Set([song.artist.toLowerCase()]);
  return rows.filter((r) => {
    const who = r.artist.toLowerCase();
    if (r.id === song.id || !title || plainTitle(r.title) !== title || NO_VOICE.test(r.title) || SYNTH.test(`${r.title} ${r.artist}`) || seen.has(who)) return false;
    seen.add(who);
    return true;
  });
}

/** The line of another version that says the same thing, or null. `kana(text)` = the reading of a text. */
export function sameLine(text, lines, kana) {
  const target = units(kana(text));
  let best = null;
  for (const l of lines) {
    const { score } = align(target, units(kana(l.text)));
    if (score >= SAME_LINE && score > (best?.score ?? 0)) best = { ...l, score };
  }
  return best;
}
