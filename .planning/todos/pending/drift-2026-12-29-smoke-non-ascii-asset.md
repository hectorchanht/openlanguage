---
created: 2026-12-29
class: drift
source: .planning/audits/drift-2026-12-29.md (finding 13)
severity: low
repo: hectorchanht/openlanguage
---

# The live gate would report a working non-ASCII asset URL as unreachable

## Evidence
- `.smoke/check-site.py:67-77`: `http_get` does not percent-encode; urllib raises and it reads as status 0
- `.tests/check-site-live.test.mjs:190` `todo` test; no such asset on the page today

## Next step
Fix in the canonical dawn-test-kit `landing/check-site.py`, then re-vendor.

## Done when
- The test passes with its `todo` flag removed.
