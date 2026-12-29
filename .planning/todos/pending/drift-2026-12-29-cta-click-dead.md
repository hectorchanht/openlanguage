---
created: 2026-12-29
class: drift
source: .planning/audits/drift-2026-12-29.md (finding 9)
severity: low
repo: hectorchanht/openlanguage
---

# `cta_click` can never fire

## Evidence
- `index.html:485-486` listens for `data-cta`; no element in the page carries it
- Reported since 2026-12-07, never ticketed

## Next step
Tag the links worth counting (for example OpenMusic) or drop the listener from the site wiring.

## Done when
- A click produces the event, or the code is gone.
