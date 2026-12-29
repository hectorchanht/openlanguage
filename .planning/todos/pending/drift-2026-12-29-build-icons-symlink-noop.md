---
created: 2026-12-29
class: drift
source: .planning/audits/drift-2026-12-29.md (finding 12)
severity: low
repo: hectorchanht/openlanguage
---

# `scripts/build-icons.mjs` does nothing, with exit 0, through a symlinked path

## Evidence
- `scripts/build-icons.mjs:57` compares `process.argv[1]` with the resolved module path
- Reproduced today: run through a symlink, no output, no files written, exit 0

## Next step
Compare real paths (`fs.realpathSync(process.argv[1])`).

## Done when
- The command writes the icons through a symlink, with a test.
