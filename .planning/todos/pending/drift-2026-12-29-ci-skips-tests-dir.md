---
created: 2026-12-29
class: drift
source: .planning/audits/drift-2026-12-29.md (finding 4)
severity: medium
repo: hectorchanht/openlanguage
---

# CI never runs `.tests/`: 85 of the 90 tests are run by hand only

## Evidence
- `.github/workflows/icons.yml:14` runs only `test/icons.test.mjs` (5 tests); no other workflow calls `node --test`
- `.tests/README.md:5` documents the full command `node --test .tests/*.mjs test/*.mjs`
- It has already hurt: `74e7bc2` (2026-12-26) broke `page.test.mjs` on load, found two days later (`coverage-2026-12-28.md`)
- Reported 2026-12-21 and 2026-12-28, never ticketed

## Next step
Run the full command in CI on push and pull request (extend `icons.yml` or add `test.yml`).

## Done when
- A broken `.tests/` file turns a push red.
