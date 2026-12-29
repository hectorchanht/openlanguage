---
created: 2026-12-29
class: drift
source: .planning/audits/drift-2026-12-29.md (finding 2)
severity: medium
repo: hectorchanht/openlanguage
---

# No analytics opt-out that works for this site

## Evidence
- `index.html:148` says "opt-out in footer/settings"; `index.html:183` says the toggle must call `DA.setOptOut`
- `DA.setOptOut` (`index.html:438`) is never called by the page
- The footer Privacy link (`index.html:139`) goes to dawnstudio.app. The opt-out there writes localStorage on that origin, which this site cannot read
- Only Do Not Track stops collection (`index.html:227-231`)

## Next step
Add a small toggle here that calls `DA.setOptOut`, preferably through the shared Dawn footer so every site gets it.

## Done when
- A visitor can turn analytics off on this site, and a test clicks the control and sees no events.
