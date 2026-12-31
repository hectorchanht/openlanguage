# Tests

No install needed: Node >= 24 and Python 3, standard library only. This is a dot-dir, so the Pages deploy never ships it.

- Run the suite: `node --test .tests/*.mjs test/*.mjs`. `todo` tests are known bugs; they do not turn it red.
- Prove the gate, chrome-wrapper, publish, icon, learning-engine, sync and API tests can fail: `python3 .tests/mutation-check.py`. It breaks one thing at a time in a temp copy; your checkout is not touched. `SURVIVED` = a missing test. `STALE` = the code changed; update that entry in `BREAKS`.
- The learning page in a real browser (320 px, real songs and audio, stubbed speech recogniser): run `npx wrangler d1 migrations apply LEARNERS --local` once, start `npx wrangler pages dev`, then in a folder outside the repo `npm i playwright-core`, copy `.tests/e2e/*.mjs` there and run `node learn.mjs [base URL] [screenshot folder]` and `node account-voices.mjs` the same way (account, other singers, sing back). It uses the installed Chrome. Run both from this machine after any change to the page: `watch.yml` tries them after every push, but skips them while OpenMusic challenges GitHub's addresses.
- The live API: `node .tests/watch.mjs [base URL]`. A red line names what is broken, with the upstream answer; most often a music source or OpenMusic is down. "Not checked" means OpenMusic's Bot Fight Mode challenged the address it ran from.
- Coverage runs are recorded in `.planning/audits/coverage-<date>.md`. After adding tests for new code, add a break for it to `BREAKS`.
