# Tests

No install needed: Node >= 20 and Python 3, standard library only. This is a dot-dir, so the Pages deploy never ships it.

- Run the suite: `node --test .tests/*.mjs test/*.mjs`. `todo` tests are known bugs; they do not turn it red.
- Prove the gate, chrome-wrapper, publish and icon tests can fail: `python3 .tests/mutation-check.py`. It breaks one thing at a time in a temp copy; your checkout is not touched. `SURVIVED` = a missing test. `STALE` = the code changed; update that entry in `BREAKS`.
- Coverage runs are recorded in `.planning/audits/coverage-<date>.md`. After adding tests for new code, add a break for it to `BREAKS`.
