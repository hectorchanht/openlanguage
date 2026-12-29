---
created: 2026-12-29
class: drift
source: .planning/audits/drift-2026-12-29.md (finding 17)
severity: low
repo: hectorchanht/openlanguage
---

# The push smoke check may test the previous deploy

## Evidence
- `.github/workflows/smoke.yml:22` sleeps a fixed 90 s and does not confirm the new version is live
- `.github/workflows/dawn-publish.yml:30` waits up to 1200 s for the same deploy

## Next step
Fix in dawn-test-kit `landing/smoke.yml` (vendored): poll until the live page matches the commit.

## Done when
- A slow deploy cannot give a green result for the old page.
