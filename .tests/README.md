# Tests

No install needed: Node >= 24 and Python 3, standard library only. This is a dot-dir, so the Pages deploy never ships it.

- Run the suite: `node --test .tests/*.mjs test/*.mjs`. `todo` tests are known bugs; they do not turn it red.
- Prove the gate, chrome-wrapper, publish, icon, learning-engine and API tests can fail: `python3 .tests/mutation-check.py`. It breaks one thing at a time in a temp copy; your checkout is not touched. `SURVIVED` = a missing test. `STALE` = the code changed; update that entry in `BREAKS`.
- The learning page in a real browser (320 px, real songs and audio, stubbed speech recogniser): start `npx wrangler pages dev .`, then in a folder outside the repo `npm i playwright-core`, copy `.tests/e2e/learn.mjs` there and run `node learn.mjs [base URL] [screenshot folder]`. It uses the installed Chrome. Run it after any change to `app/` or `functions/api/`, and once against the live site after a deploy.
- Coverage runs are recorded in `.planning/audits/coverage-<date>.md`. After adding tests for new code, add a break for it to `BREAKS`.
