---
created: 2026-12-29
class: drift
source: .planning/audits/drift-2026-12-29.md (finding 5)
severity: medium
repo: hectorchanht/openlanguage
---

# Local `main` was 11 commits ahead of `origin/main`: the test suite is not on the remote default branch

## Evidence
- `git rev-list --count origin/main..main` at `cc0df1a`: 11 (tests, audits and merges only)
- `origin/main` is `ee672ac`, which has no `.tests/` and no `.planning/`
- CI on branch `worktree-coverage-audit-2026-12-28` is green for the same work
- Same pitfall as `coverage-2026-12-14.md` finding 5; new worktrees start from `origin/main`, so they start without the tests

## Next step
Push `main`. This audit follows the global rule that pushing is separate from merging, so it did not push.

## Done when
- `git rev-list --count origin/main..main` prints 0.
