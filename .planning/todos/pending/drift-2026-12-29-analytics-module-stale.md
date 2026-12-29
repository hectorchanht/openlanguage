---
created: 2026-12-29
class: drift
source: .planning/audits/drift-2026-12-29.md (finding 3)
severity: medium
repo: hectorchanht/openlanguage
---

# Inlined Dawn Analytics is v1.3.0; the shared source is v1.5.0, and no gate notices

## Evidence
- `index.html:257` `$lib_version: '1.3.0'`; canonical `browser/dawn-analytics.js` is 1.5.0
- `check-inline.mjs index.html` (dawn-analytics) -> FAIL, stale or edited copy, exit 1
- Effect: `session_end` sends `duration_bucket` (`index.html:425`); v1.5.0 sends `duration_s`, the name in the standard
- `index.html:152` names that check as the proof a copy is current, but no workflow here runs it

## Next step
Re-inline the canonical file byte for byte (keep the site wiring at `index.html:477-499`), then run `check-inline.mjs` in CI.

## Done when
- `check-inline.mjs` passes and CI turns red when the copy is old.
