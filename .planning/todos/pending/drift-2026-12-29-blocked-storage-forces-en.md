---
created: 2026-12-29
class: drift
source: .planning/audits/drift-2026-12-29.md (finding 10)
severity: low
repo: hectorchanht/openlanguage
---

# A Chinese browser with blocked storage opens in English

## Evidence
- `index.html:146`: `localStorage.getItem` throws before `navigator.language` is read, so `l` stays `en`
- `.tests/page.test.mjs:142` pins the current behaviour

## Next step
Read the browser language first, then try the saved choice.

## Done when
- With storage blocked, a zh browser opens in 繁中 and the test says so.
