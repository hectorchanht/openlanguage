# check-site results — openlanguage

Run: 2026-12-10, `.smoke/check-site.py` v1.0.0 (MD5 `ec8acf29b2566bd9ae9a66e4b6cfb7e8`, vendored from hectorchanht/dawn-test-kit@a930f3a `landing/check-site.py`), renderer: headless Chrome.

**Result: PASS** (exit 0)

## repo tree (`index.html`)

| check | result | detail |
|---|---|---|
| load | PASS | index.html |
| text | PASS | 3653 chars (min 800, renderer=chrome) |
| goal | PASS | END GOAL marker found |
| roadmap | PASS | ROADMAP marker found |
| lang | PASS | EN=ok 繁中=ok (繁中 flip + EN markup) |
| og | PASS | https://openlanguage.dawnstudio.app/og.png 1200x630 (want 1200x630) |
| assets | PASS | 5 assets ok |

## https://openlanguage.dawnstudio.app/

| check | result | detail |
|---|---|---|
| load | PASS | https://openlanguage.dawnstudio.app/ -> 200 |
| text | PASS | 3653 chars (min 800, renderer=chrome) |
| goal | PASS | END GOAL marker found |
| roadmap | PASS | ROADMAP marker found |
| lang | PASS | EN=ok 繁中=ok (繁中 flip + EN markup) |
| og | PASS | https://openlanguage.dawnstudio.app/og.png 1200x630 (want 1200x630) |
| assets | PASS | 6 assets ok |

## Re-run

```bash
python3 .smoke/check-site.py          # repo tree + live site; exit 1 = broken
python3 .smoke/check-site.py --json
```

CI: `.github/workflows/smoke.yml` runs it on every push to main and daily. Do not edit `.smoke/check-site.py` here — edit the canonical copy in dawn-test-kit and re-vendor.
