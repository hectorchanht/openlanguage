---
created: 2026-12-29
class: drift
source: .planning/audits/drift-2026-12-29.md (finding 1)
severity: high
repo: hectorchanht/openlanguage
---

# READMEs say "no trackers"; the site runs PostHog and Cloudflare Web Analytics

## Evidence
- `README.md:9` (無 tracker), `README.en.md:9` (no trackers): text dates from the founding commits of 2026-11-24
- `index.html:149-500`: Dawn Analytics, sends to `us.i.posthog.com` (`index.html:190`) since `4edb1f5`
- The live HTML served to a browser also carries `static.cloudflareinsights.com/beacon.min.js`, which is not in the repo
- `ee672ac` (2026-12-27) rewrote both READMEs and kept the claim; the page footer dropped it in `0286e87`
- Reported in the coverage audits since 2026-12-07, never ticketed

## Next step
Replace the claim in both READMEs with what the shared privacy page (https://dawnstudio.app/privacy) says: anonymous analytics, no cookies.

## Done when
- Neither README says "no trackers"; both agree with the privacy page.
