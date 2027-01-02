# OpenLanguage

**[繁體中文](README.md) | [English](README.en.md)**

OpenLanguage is a free Dawn platform to learn any language through songs: pick one song you love, split it line by line, loop one line until you can sing it. Real human voices, never robots.

Live: https://openlanguage.dawnstudio.app/

A Dawn Studio product. `/` introduces it; `/learn` is the learning page: search a song → split it into lines → loop one line → tap a word for its reading → say the line. Three clear renders in a row count as recalled; FSRS then schedules the reviews and the readings fade as recall holds. Japanese has full readings; other languages can be looped and checked.

## Develop

No build and no `npm install`; Cloudflare Pages serves this repo as it is. Needs Node 24.

- Tests: `npm test`; `python3 .tests/mutation-check.py` proves they can fail.
- Run it: `npx wrangler pages dev .`, then open `/learn`.
- `app/`: the learning page. `reading.js` readings, `gate.js` the voice check, `core.js` the learner record (knows nothing of songs or languages, so OpenAcademy can share it), `loop.js` the line loop, `sync.js` the account sync, `account.js` its sign-in panel (both sites use it), `versions.js` the same line by other singers, `take.js` the sing-back recording.
- `app/vendor/`: written by `node scripts/vendor.mjs sync` from pinned versions (OpenMusic's lyric and furigana engines, ts-fsrs, wanakana, tongwen-dict). Never edit it by hand.
- `functions/api/`: the only door to the OpenMusic API (Netease and QQ search, lyrics, play link, translation, account).
- After adding a file, update `_routes.json` with dawn-publish `sync`; until then it answers 404 live.

## Data

- Progress stays in the browser (`localStorage`: `dawn-learner-v1`). Signed in with a Dawn account (the OpenMusic account, by emailed code), it is also kept in this site's D1 table `learners` and merged on every device (`app/core.js` `mergeRecords`). D1 holds no email, only `openmusic:<user id>`.
- OpenAcademy runs the same engine (`core.js`, `sync.js`) on the same API (`/api/account`, `/api/learner`), so a learner has one record.
- There are two databases: `openlanguage-learner` (production) and `openlanguage-learner-preview` (every branch), set in `wrangler.jsonc`. Apply a new `migrations/*.sql` before the deploy, preview first: `npx wrangler d1 migrations apply LEARNERS --remote --env preview`, then `--remote`. With no token, run the same SQL through `cf-api.yml` in `dawn-infra` and record the file name in `d1_migrations`. Only add; never drop or change a column.
- Sing-back recordings stay in the page's memory: never uploaded, never saved.
- Speech is recognised by the browser's own service (Google in Chrome, Apple in Safari); this site never receives a recording.
- Anonymous usage statistics (Dawn Analytics), with a switch at the foot of the front page and of the learning page (one setting); no song titles or lyrics. A voice check records only the language, the score and whether it passed, to tune `PASS_SCORE`.
- Readings: JMdict and KANJIDIC2, EDRDG, CC BY-SA.

App icons: `node scripts/build-icons.mjs` draws them; `node --test test/icons.test.mjs` (CI on every push) checks the committed pixels: one field to the edge, mark inside the crop circle.
