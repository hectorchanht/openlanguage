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
from concurrent.futures import ThreadPoolExecutor

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
GATE, CHROME = ".smoke/check-site.py", "scripts/dawn-chrome.mjs"
EDGE, ROUTES, ICONS = "functions/_middleware.js", "_routes.json", "scripts/build-icons.mjs"
READING, VOICE, CORE, TRAD = "app/reading.js", "app/gate.js", "app/core.js", "app/trad.js"
SYNC, VERSIONS, LOOP = "app/sync.js", "app/versions.js", "app/loop.js"
WHO, ACCOUNT, LEARNER = "functions/api/_account.js", "functions/api/account.js", "functions/api/learner.js"
SEARCH, SONG, GLOSS = "functions/api/search.js", "functions/api/song.js", "functions/api/gloss.js"
SUITE = {GATE: ".tests/check-site-live.test.mjs", CHROME: ".tests/dawn-chrome.test.mjs",
         EDGE: ".tests/publish.test.mjs", ROUTES: ".tests/publish.test.mjs", ICONS: ".tests/build-icons.test.mjs",
         **{f: ".tests/learn.test.mjs" for f in (READING, VOICE, TRAD)}, CORE: ".tests/learn.test.mjs .tests/sync.test.mjs",
         **{f: ".tests/sync.test.mjs" for f in (SYNC, WHO, ACCOUNT, LEARNER)},
         **{f: ".tests/versions.test.mjs" for f in (VERSIONS, LOOP)},
         **{f: ".tests/api.test.mjs" for f in (SEARCH, SONG, GLOSS)}}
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
    (READING, "!CREDIT.test(l.text)", "true"),
    (READING, "main[main.length - 1].time === l.time", "false"),
    (READING, "song === 'ja' && [...text]", "true || [...text]"),
    (READING, "return 'wa'", "return 'ha'"),
    (READING, "s.variants.includes(pins[s.surface])", "false"),
    (VOICE, "PASS_SCORE = 0.85", "PASS_SCORE = 0.5"),
    (VOICE, "if (a.score > best.score)", "if (false)"),
    (VOICE, "hiragana(String(text)", "(String(text)"),
    (CORE, "streak < need", "streak < 1"),
    (CORE, "...(due ? rate(it, Rating.Good, now) : it)", "...rate(it, Rating.Good, now)"),
    (CORE, "{ ...it, at: now, streak: 0 }), event: 'miss'", "it), event: 'miss'"),
    (CORE, "firstPassMs: it.firstPassMs ?? it.ms", "firstPassMs: it.ms"),
    (CORE, "Rating.Again", "Rating.Easy"),
    (CORE, "if (card && isObject(it.data))", "if (isObject(it?.data))"),
    (CORE, "[(i) => i.at, ", "["),
    (CORE, "theirs > mine ||", "true ||"),
    (CORE, "Math.max(a.ms, b.ms)", "a.ms + b.ms"),
    (TRAD, "let n = Math.min(MAX_PHRASE, text.length - i)", "let n = 1"),
    (SEARCH, "res.ok ? await res.json() : null", "[]"),
    (SEARCH, ".replace(/^http:/, 'https:')", ""),
    (SEARCH, "songs.length ? 'public, max-age=300' : 'no-store'", "'public, max-age=300'"),
    (SONG, "if (!isSongId(id))", "if (false)"),
    (SONG, "if (!r.ok) throw new Error(`lyrics answered ${r.status}`);", ""),
    (SONG, "&& bytes >= seconds * MIN_BYTES_PER_SECOND", ""),
    (SONG, "url ?? rescue({ id, ...about })", "url"),
    (SONG, "&& Math.abs(r.duration - seconds) <= 1.5", ""),
    (SONG, "&& singers(r.artist).some((x) => who.includes(x))", ""),
    (SONG, "&& NO_VOICE.test(r.name) === NO_VOICE.test(title)", ""),
    (GLOSS, "if (from && from !== new URL(request.url).origin)", "if (false)"),
    (GLOSS, "text.length > 200", "false"),
    (GLOSS, "if (!out?.flags?.[0])", "if (!out)"),
    (SONG, "d.song_lyric ?? ''", "''"),
    (SEARCH, "Object.hasOwn(SOURCES, from)", "SOURCES[from]"),
    (SYNC, "if (text !== canonical(mine)) this.set(both);", "this.set(remote);"),
    (SYNC, "if (text === canonical(remote)) return;", ""),
    (SYNC, "      theirs = answer;", "      return;"),
    (SYNC, "this.again = true; return", "return"),
    (SYNC, "    if (before) this.putAside();", ""),
    (SYNC, "    this.putAside();\n    this.tell", "    this.tell"),
    (SYNC, "      this.claim(theirs.owner);", "      if (!i) this.claim(theirs.owner);"),
    (SYNC, "|| !this.dirty", ""),
    (SYNC, "base: rev };", "};"),
    (SYNC, "&& !unsaved", ""),
    (SYNC, "=== 'failed' ? this.start()", "=== 'never' ? this.start()"),
    (LEARNER, "body.owner !== owner", "false"),
    (SYNC, "if (!await this.sync() && this.user && !unsaved) throw new Error('not-saved');", ""),
    (SYNC, "if (e.status === 401) this.user = null;", ""),
    (WHO, "if (!res.ok) throw new Error(`session answered ${res.status}`);", "if (!res.ok) return null;"),
    (WHO, "HttpOnly; ", ""),
    (WHO, "|| DOORS.includes(from)", "|| from?.endsWith('.dawnstudio.app')"),
    (WHO, "(read && !request.headers.get('origin'))", "!request.headers.get('origin')"),
    (ACCOUNT, "if (wait) return", "if (false) return"),
    (ACCOUNT, "if (token) await endSession(token)", "if (false) await endSession(token)"),
    (LEARNER, "AND rev = ?4", "AND ?4 = ?4"),
    (LEARNER, "ON CONFLICT (owner) DO NOTHING", "ON CONFLICT (owner) DO UPDATE SET record = excluded.record"),
    (LEARNER, "JSON.stringify(parseRecord(JSON.stringify(body.record)))", "JSON.stringify(body.record)"),
    (LEARNER, "new TextEncoder().encode(text).length > MAX_BYTES", "false"),
    (VERSIONS, "|| seen.has(who)", ""),
    (VERSIONS, "SYNTH.test(`${r.title} ${r.artist}`)", "false"),
    (VERSIONS, "SAME_LINE = 0.8", "SAME_LINE = 0"),
    (LOOP, "if (after) { this.pause(); after(); return; }", ""),
]


def red(repo, suite):
    try:
        return subprocess.run(["node", "--test", *suite.split()], cwd=repo, capture_output=True, timeout=60).returncode != 0
    except subprocess.TimeoutExpired:
        return True  # a break that hangs the code is caught too


def check(suite):
    """Every break of one suite, in its own copy of the repo. Returns the report lines and the number not caught."""
    lines, bad = [], 0
    with tempfile.TemporaryDirectory() as tmp:
        repo = os.path.join(tmp, "repo")
        shutil.copytree(ROOT, repo, ignore=shutil.ignore_patterns(".git", ".claude", ".codegraph", ".wrangler", "node_modules"))
        if red(repo, suite):
            return ["suite is red before any break: " + suite], 1
        for file, old, new in [b for b in BREAKS if SUITE[b[0]] == suite]:
            path = os.path.join(repo, file)
            with open(path, encoding="utf-8") as f:
                src = f.read()
            if src.count(old) != 1:
                state = "STALE"  # the code moved on: update this entry
            else:
                with open(path, "w", encoding="utf-8") as f:
                    f.write(src.replace(old, new))
                state = "caught" if red(repo, suite) else "SURVIVED"
                with open(path, "w", encoding="utf-8") as f:
                    f.write(src)
            bad += state != "caught"
            lines.append("%-8s %s: %r -> %r" % (state, file, old, new))
    return lines, bad


def main():
    bad = 0
    with ThreadPoolExecutor(4) as pool:
        for lines, n in pool.map(check, sorted(set(SUITE.values()))):
            print("\n".join(lines), flush=True)
            bad += n
    print("%d breaks, %d not caught" % (len(BREAKS), bad))
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main())
