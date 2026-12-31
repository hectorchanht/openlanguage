// Tests for the deploy gate itself: .smoke/check-site.py must go red when the landing
// is broken. Each case breaks ONE thing in a temp copy of the site and expects exactly
// that check to fail. Offline: --no-live, and no Chrome (raw HTML renderer).
//
//   node --test .tests/*.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FILES = fs.readdirSync(ROOT).filter((f) => /\.(html|png|ico|svg|webmanifest)$/.test(f));

function check(breakIt = () => {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'check-site-'));
  try {
    for (const f of FILES) fs.copyFileSync(path.join(ROOT, f), path.join(dir, f));
    breakIt({
      rm: (f) => fs.rmSync(path.join(dir, f)),
      write: (f, body) => fs.writeFileSync(path.join(dir, f), body),
      edit: (from, to) => {
        const f = path.join(dir, 'index.html');
        const before = fs.readFileSync(f, 'utf8');
        const after = before.replaceAll(from, to);
        assert.notEqual(after, before, `fixture edit matched nothing: ${from}`);
        fs.writeFileSync(f, after);
      },
    });
    const r = spawnSync('python3', [path.join(ROOT, '.smoke/check-site.py'), '--repo', dir, '--no-live', '--json'],
      { encoding: 'utf8', env: { ...process.env, CHECK_SITE_CHROME: 'none' } });
    assert.ok(r.stdout, r.stderr);
    const out = JSON.parse(r.stdout);
    return { code: r.status, pass: out.pass, failed: out.targets[0].checks.filter((c) => !c.pass).map((c) => c.check) };
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test('gate: the site as committed passes', () => {
  assert.deepEqual(check(), { code: 0, pass: true, failed: [] });
});

for (const [name, failed, breakIt] of [
  ['a missing icon', ['assets'], (s) => s.rm('favicon.svg')],
  ['a missing og image', ['og'], (s) => s.rm('og.png')],
  ['an og image of the wrong size', ['og'], (s) => s.write('og.png', fs.readFileSync(path.join(ROOT, 'favicon-32.png')))],
  ['an og image on another host', ['og'], (s) => s.edit('content="https://openlanguage.dawnstudio.app/og.png"', 'content="https://example.com/og.png"')],
  ['no END GOAL section', ['goal'], (s) => s.edit(/end\s+goal|最終目標|終極目標/gi, 'x')],
  ['no ROADMAP section', ['roadmap'], (s) => s.edit(/road\s*map|路線圖/gi, 'x')],
  ['no language button', ['lang'], (s) => s.edit(/<button class="[^"]*\blangbtn\b[^"]*"[\s\S]*?<\/button>/g, '')],
]) {
  test(`gate: ${name} fails with exit 1`, () => {
    assert.deepEqual(check(breakIt), { code: 1, pass: false, failed });
  });
}

test('gate: an empty page fails the text check', () => {
  const r = check((s) => s.edit(/<body[\s\S]*<\/body>/g, '<body></body>'));
  assert.equal(r.code, 1);
  assert.ok(r.failed.includes('text'));
});

test('gate: no index.html is a load failure, exit 2', () => {
  assert.deepEqual(check((s) => s.rm('index.html')), { code: 2, pass: false, failed: ['load'] });
});
