---
created: 2026-12-29
class: drift
source: .planning/audits/drift-2026-12-29.md (finding 6)
severity: medium
repo: hectorchanht/openlanguage
---

# Analytics stops after a back/forward cache restore

## Evidence
- `index.html:421-432`: `endSession` disables tracking on `pagehide`; nothing handles `pageshow`
- `.tests/page.test.mjs:427` `todo` test, known since 2026-12-21 (shown in a fake DOM, not in a real browser)
- Canonical v1.5.0 has the same code, so re-inlining does not fix it

## Next step
Fix in the canonical dawn-analytics repo (resume on `pageshow` with `persisted`), then re-inline here.

## Done when
- The test passes with its `todo` flag removed.
