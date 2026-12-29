---
created: 2026-12-29
class: drift
source: .planning/audits/drift-2026-12-29.md (finding 19)
severity: low
repo: hectorchanht/openlanguage
---

# No CLAUDE.md, so repo rules live only in comments and old audits

## Evidence
- No CLAUDE.md or AGENTS.md at the root
- Rules an agent needs are scattered: shared copies must not be edited (`.smoke/RESULTS.md:38`, `functions/_middleware.js:4`, `index.html:150-152`), chrome sync (`dawn-chrome.json:2`), allowlist sync (`dawn-publish.yml:3`), test command (`.tests/README.md:5`)

## Next step
Add a short CLAUDE.md that points to those rules and the test command.

## Done when
- One file at the root names every shared copy, its source and its sync or check command.
