---
created: 2026-12-29
class: drift
source: .planning/audits/drift-2026-12-29.md (finding 8)
severity: medium
repo: hectorchanht/openlanguage
---

# Docs miss the publish allowlist, and one gives a wrong reason for what stays private

## Evidence
- `README.md:9`, `README.en.md:9` say only "single static page". Since `0665db7` every request off the allowlist goes to `functions/_middleware.js` and answers 404
- So a new site file answers 404 until `_routes.json` lists it. CI catches it, but neither README says so or how to `sync`
- `.tests/README.md:3` and `.tests/page.test.mjs:9` say a dot-dir never ships. The `0665db7` message says Pages did serve workflows and tests; the allowlist is what blocks them
- READMEs also omit the test suite, the smoke check and the shared header/footer `sync`

## Next step
Add a short "Develop" part to both READMEs (tests, chrome sync, publish sync) and correct the dot-dir sentences.

## Done when
- A reader can add a site file from the README alone, and no doc credits the dot-dir.
