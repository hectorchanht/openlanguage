---
name: openlanguage-live-red
description: assurance mac32:openlanguage-live is red — find which outside server broke, and why a link that plays may still be wrong.
symptoms: openlanguage-live ok is false expected true, the founding song has lines and plays no link plays, only a clip plays, stream-url unavailable 404, api.qijieya.cn meting Deprecated html, JBSou link 30 s long
---

# openlanguage-live red

1. `node .tests/watch.mjs` from the Mac (GitHub's addresses are challenged). Each red line names what broke.
2. **no link plays / only a clip plays**: ask each source for the same song and measure the file, not the status:
   `node .tests/sources.mjs ['title singer' …]` (Netease through JBSou, QQ, Kuwo, Kugou).
   - `openmusic.lol/api/stream-url?source=netease&id=…` → 404 `unavailable` for *every* song = the Meting host (`api.qijieya.cn`) is out.
     `/api/netease/url` then answers 200 `text/html`. Since 2027-01-01 `/api/song` goes on by itself: JBSou (same id), then Kuwo.
   - Still red = those two failed as well. Check `/api/jbsou/resolve` and `/api/kuwo/search` + `/api/kuwo/detail`, then the matching rules in
     `functions/api/song.js` (title, singer, length within 1.5 s).
3. All checks red = openmusic.lol itself; one search red = that source's adapter in the openmusic repo (`src/lib/proxy/`).
4. Done = the runner's own verdict in agent-board `assurance-state.json` is `live`.

## Traps
- JBSou gives a 30 s clip (480813 bytes) for paid Netease songs. It answers 206 `audio/mpeg`, so a status check passes. Judge by bytes per second.
- Kuwo gives FLAC (30–46 MB) whatever `level` asks for, so it is the second choice.
- The lines are timed to Netease's recording. Another version of the song has other times: never relax the length check to get a green.
- The board runs the `watch.mjs` of the main checkout, `~/repos/openlanguage`: after a push, merge `origin/main` there.
- `functions/` may import from `app/` only files without the furigana engine (it cannot be bundled): `npx wrangler pages functions build --outdir <temp>` shows it before the push.
