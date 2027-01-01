// What a song title says, apart from its version. Used by the page and by functions/api/song.js, whose bundler
// cannot take the furigana engine: import nothing here.
const BRACKETS = /[(（\[【〔「『《<＜].*?[)）\]】〕」』》>＞]/g;
const TAIL = /\s(?:-|–|—|~|feat\.?|ft\.?|cover|ver\.?|version|remix|live)(?:\s.*|$)/;
export const NO_VOICE = /off\s*vocal|instrumental|\binst\b|karaoke|カラオケ|伴奏|纯音乐|純音樂|オルゴール|music\s*box|钢琴|鋼琴|piano|ピアノ|guitar\s*solo|オフボーカル/i;

/** A title without what a version adds to it: "Song (Live) - cover" → "song". */
export function plainTitle(title) {
  const t = title.normalize('NFKC').toLowerCase(), bare = t.replace(BRACKETS, ' ').replace(TAIL, '').trim();
  return (bare || t).replace(/[\s・·.,!！?？'’"~〜～-]+/g, '');
}
