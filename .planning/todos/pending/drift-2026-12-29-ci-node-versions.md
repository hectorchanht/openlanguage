---
created: 2026-12-29
class: drift
source: .planning/audits/drift-2026-12-29.md (finding 16)
severity: low
repo: hectorchanht/openlanguage
---

# CI uses three Node versions, one past end of life

## Evidence
- `.github/workflows/dawn-chrome.yml:12` uses 20, `icons.yml:13` uses 22, `dawn-publish.yml:18` uses 24
- Node 20 support ended April 2026; `.tests/README.md:3` still names Node >= 20

## Next step
Use Node 24 in all three and update the README line.

## Done when
- One supported version in every workflow.
