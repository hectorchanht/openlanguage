---
created: 2026-12-29
class: drift
source: .planning/audits/drift-2026-12-29.md (finding 11)
severity: low
repo: hectorchanht/openlanguage
---

# `scripts/dawn-chrome.mjs` fails when the checkout path contains a space

## Evidence
- `scripts/dawn-chrome.mjs:18` uses `URL.pathname` instead of `fileURLToPath`
- `.tests/dawn-chrome.test.mjs:72` `todo` test; it fails loudly and CI is not affected

## Next step
Fix in the shared wrapper and copy it to every repo that has it (see the cross-repo copies finding).

## Done when
- The test passes with its `todo` flag removed.
