// Simplified → Traditional for translations, which OpenMusic sends back in Simplified and converts on its own page.
// Same dictionary as the shared @dawn-studio/zh-convert (tongwen-dict); that package needs a bundler, this site has none.
export function toTraditional(text, chars, phrases) {
  let out = '';
  for (let i = 0; i < text.length;) {
    let n = Math.min(MAX_PHRASE, text.length - i);
    while (n > 1 && !Object.hasOwn(phrases, text.slice(i, i + n))) n--;
    const piece = n > 1 ? text.slice(i, i + n) : String.fromCodePoint(text.codePointAt(i));
    out += n > 1 ? phrases[piece] : Object.hasOwn(chars, piece) ? chars[piece] : piece;
    i += piece.length;
  }
  return out;
}
const MAX_PHRASE = 8;
