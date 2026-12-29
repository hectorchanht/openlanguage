---
created: 2026-12-29
class: drift
source: .planning/audits/drift-2026-12-29.md (finding 15)
severity: low
repo: hectorchanht/openlanguage
---

# CSS left from before the shared header/footer

## Evidence
- `index.html:34-36` `.headlinks`, `:51-56` `.cards` / `.card`, `:57` `blockquote`, `:58-59` `.footbrand`, `:60` `.small`
- No element in the page uses them

## Next step
Delete the unused rules.

## Done when
- Every class selector in the page style matches an element.
