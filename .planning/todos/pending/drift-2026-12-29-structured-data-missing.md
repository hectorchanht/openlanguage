---
created: 2026-12-29
class: drift
source: .planning/audits/drift-2026-12-29.md (finding 18)
severity: low
repo: hectorchanht/openlanguage
---

# No structured data on the public page

## Evidence
- `index.html:1-104` has description, canonical and social tags but no `application/ld+json`
- The Dawn SEO rule (canon, 2026-10-24) and the board template (conv-680) both ask for it

## Next step
Add a small JSON-LD block (WebSite or SoftwareApplication, publisher Dawn Studio).

## Done when
- The block is on the page and validates.
