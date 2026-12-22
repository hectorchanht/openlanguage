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
SUITE = {GATE: ".tests/check-site-live.test.mjs", CHROME: ".tests/dawn-chrome.test.mjs"}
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
