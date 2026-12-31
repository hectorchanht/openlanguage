# OpenLanguage

**[繁體中文](README.md) | [English](README.en.md)**

OpenLanguage is a free Dawn platform to learn any language through songs: pick one song you love, split it line by line, loop one line until you can sing it. Real human voices, never robots.

Live: https://openlanguage.dawnstudio.app/

A Dawn Studio product. `/` introduces it; `/learn` is the learning page: search a song → split it into lines → loop one line → tap a word for its reading → say the line. Three clear renders in a row count as recalled; FSRS then schedules the reviews and the readings fade as recall holds. Japanese has full readings; other languages can be looped and checked.

## Develop

No build and no `npm install`; Cloudflare Pages serves this repo as it is. Needs Node 24.

- Tests: `npm test`; `python3 .tests/mutation-check.py` proves they can fail.
- Run it: `npx wrangler pages dev .`, then open `/learn`.
- `app/`: the learning page. `reading.js` readings, `gate.js` the voice check, `core.js` the learner record (knows nothing of songs or languages, so OpenAcademy can share it), `loop.js` the line loop.
- `app/vendor/`: written by `node scripts/vendor.mjs sync` from pinned versions (OpenMusic's lyric and furigana engines, ts-fsrs, wanakana, tongwen-dict). Never edit it by hand.
- `functions/api/`: the only door to the OpenMusic API (search, lyrics, play link, translation).
- After adding a file, update `_routes.json` with dawn-publish `sync`; until then it answers 404 live.

## Data

- Progress stays in the browser (`localStorage`: `dawn-learner-v1`). There is no account sync yet.
- Speech is recognised by the browser's own service (Google in Chrome, Apple in Safari); this site never receives a recording.
- Anonymous usage statistics (Dawn Analytics), with a switch at the foot of the learning page; no song titles or lyrics.
- Readings: JMdict and KANJIDIC2, EDRDG, CC BY-SA.

App icons: `node scripts/build-icons.mjs` draws them; `node --test test/icons.test.mjs` (CI on every push) checks the committed pixels: one field to the edge, mark inside the crop circle.
