---
created: 2026-12-29
class: drift
source: .planning/audits/drift-2026-12-29.md (finding 14)
severity: low
repo: hectorchanht/openlanguage
---

# Two scripts are byte-identical copies in sibling repos, and one says nothing is copied

## Evidence
- `scripts/build-icons.mjs` (60 lines) is identical in openschool; it holds a hand-written PNG writer and CRC (`:36-55`)
- `scripts/dawn-chrome.mjs` (23 lines) is identical in openschool and openbible (same md5); its header says "Nothing is copied" (`:2`)
- The dup sweep compares within one repo, so it reports 0

## Next step
Reuse: serve one icon tool from dawn-studio `lib/`, fetched like dawn-publish and dawn-chrome. If the writer stays, use `zlib.crc32` from Node (>= 22.2) instead of the local `crc32`.

## Done when
- One source for each script, or a check that fails when a copy differs.
