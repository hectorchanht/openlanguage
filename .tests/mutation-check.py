#!/usr/bin/env python3
"""Prove the tests can fail: break one thing at a time in a temp copy of the repo
and expect the suite to go red. Runbook: .tests/README.md

  python3 .tests/mutation-check.py     # exit 0 = every break caught
"""
import os
import shutil
import subprocess
import sys
import tempfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
GATE, CHROME = ".smoke/check-site.py", "scripts/dawn-chrome.mjs"
EDGE, ROUTES, ICONS = "functions/_middleware.js", "_routes.json", "scripts/build-icons.mjs"
SUITE = {GATE: ".tests/check-site-live.test.mjs", CHROME: ".tests/dawn-chrome.test.mjs",
         EDGE: ".tests/publish.test.mjs", ROUTES: ".tests/publish.test.mjs", ICONS: ".tests/build-icons.test.mjs"}
# (file, exact text that occurs once, replacement)
BREAKS = [
    (GATE, "if status == 0 or status >= 400:", "if status >= 400:"),
    (GATE, "if status == 0 or status >= 400:", "if status == 0 or status >= 501:"),
    (GATE, "res.append(og_check(og_image(raw), live_get))", "pass"),
    (GATE, '    if status != 200:\n        return [("load"', '    if status == 0:\n        return [("load"'),
    (GATE, "    return 1 if loaded else 2", "    return 1"),
    (GATE, "            live = canon", "            pass"),
    (GATE, 'c == b"VP8L"', 'c == b"VP8Q"'),
    (GATE, "return (w, h)\n            i", "return (h, w)\n            i"),
    (GATE, "if r not in out:", "if True:"),
    (CHROME, "if (!res.ok)", "if (false)"),
    (CHROME, "if (cmd === 'check' &&", "if (false &&"),
    (CHROME, "r.status ?? 1", "r.status ?? 0"),
    (CHROME, "|| 'check'", "|| 'sync'"),
    (CHROME, "fs.rmSync(dir", "void (dir"),
    (EDGE, "if (isPublic(url.pathname) ||", "if (true ||"),
    (EDGE, "if (isPublic(url.pathname) ||", "if (false ||"),
    (EDGE, "|| hit(config.functions, url.pathname)", ""),
    (EDGE, ".replace(/\\.html$/, '')", ""),
    (EDGE, "path.startsWith(r.slice(0, -1))", "path.includes(r.slice(0, -1))"),
    (EDGE, "status: 404", "status: 200"),
    (EDGE, "request.method === 'HEAD' ? null : page.body", "page.body"),
    (EDGE, "new URL('/404', url)", "request.url"),
    (EDGE, "no-store", "public, max-age=3600"),
    (ROUTES, '    "/og.png",\n', ""),
    (ROUTES, '    "/404",\n', ""),
    (ROUTES, '    "/404",\n', '    "/404",\n    "/README.md",\n'),
    (ICONS, "0xedb88320", "0xedb88321"),
    (ICONS, "head[8] = 8; head[9] = 2", "head[8] = 8; head[9] = 6"),
]


def red(repo, suite):
    return subprocess.run(["node", "--test", suite], cwd=repo, capture_output=True).returncode != 0


def main():
    bad = 0
    with tempfile.TemporaryDirectory() as tmp:
        repo = os.path.join(tmp, "repo")
        shutil.copytree(ROOT, repo, ignore=shutil.ignore_patterns(".git", ".claude", ".codegraph", "node_modules"))
        for suite in SUITE.values():
            if red(repo, suite):
                print("suite is red before any break:", suite)
                return 2
        for file, old, new in BREAKS:
            path = os.path.join(repo, file)
            with open(path, encoding="utf-8") as f:
                src = f.read()
            if src.count(old) != 1:
                state = "STALE"  # the code moved on: update this entry
            else:
                with open(path, "w", encoding="utf-8") as f:
                    f.write(src.replace(old, new))
                state = "caught" if red(repo, SUITE[file]) else "SURVIVED"
                with open(path, "w", encoding="utf-8") as f:
                    f.write(src)
            bad += state != "caught"
            print("%-8s %s: %r -> %r" % (state, file, old, new))
    print("%d/%d caught" % (len(BREAKS) - bad, len(BREAKS)))
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main())
