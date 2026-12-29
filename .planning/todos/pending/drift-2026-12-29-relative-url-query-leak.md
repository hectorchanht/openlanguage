---
created: 2026-12-29
class: drift
source: .planning/audits/drift-2026-12-29.md (finding 7)
severity: medium
repo: hectorchanht/openlanguage
---

# Error messages keep the query of a relative URL

## Evidence
- `index.html:325`: `scrub()` strips queries only after `http(s)://`; the header (`index.html:169`) promises URL queries are stripped
- `.tests/page.test.mjs:437` `todo` test: `GET /api/me?token=abc failed` is sent as is
- This page makes no such request today; the risk is in products with an API. Canonical v1.5.0 has the same line

## Next step
Fix in the canonical dawn-analytics repo, then re-inline here.

## Done when
- The test passes with its `todo` flag removed.
