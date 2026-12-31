// Tests for scripts/dawn-chrome.mjs, the CI wrapper that fetches the shared Dawn
// header/footer component and runs it here. Its promise is "never a silent pass":
// anything but a component that ran and said OK must exit non-zero.
// Offline: a preload replaces fetch, so the real component is never downloaded.
//
//   node --test .tests/*.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function wrapper(component, { args = ['check'], status = 200, offline = false, script = path.join(ROOT, 'scripts/dawn-chrome.mjs') } = {}) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'chrome-test-')));
  const tmp = path.join(dir, 'tmp');
  fs.mkdirSync(tmp);
  try {
    const preload = path.join(dir, 'preload.mjs');
    fs.writeFileSync(preload, `globalThis.fetch = async (url) => {
      if (${offline}) throw new TypeError('fetch failed');
      console.error('FETCH ' + url);
      return new Response(${JSON.stringify(component)}, { status: ${status} });
    };`);
    const r = spawnSync(process.execPath,
      ['--import', pathToFileURL(preload).href, script, ...args],
      { encoding: 'utf8', env: { ...process.env, TMPDIR: tmp, TEMP: tmp, TMP: tmp } });
    return { code: r.status, out: r.stdout, err: r.stderr, left: fs.readdirSync(tmp).filter((f) => f.startsWith('dawn-chrome-')) };
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

const ECHO = 'console.log("dawn-chrome: OK " + JSON.stringify(process.argv.slice(2)));';

test('chrome check: passes when the component says OK, run on this repo, temp copy removed', () => {
  const r = wrapper(ECHO);
  assert.equal(r.code, 0, r.err);
  assert.ok(r.out.includes(JSON.stringify(['check', ROOT])), r.out);
  assert.match(r.err, /FETCH https:\/\/dawnstudio\.app\/lib\/dawn-chrome\/v1\/dawn-chrome\.mjs/);
  assert.deepEqual(r.left, []);
});

test('chrome check: no argument means check, never sync', () => {
  assert.ok(wrapper(ECHO, { args: [] }).out.includes('["check",'));
});

test('chrome sync: is passed through and needs no OK line', () => {
  const r = wrapper('console.log("did " + process.argv[2]);', { args: ['sync'] });
  assert.equal(r.code, 0);
  assert.equal(r.out, 'did sync\n');
});

for (const [name, component, opts, says] of [
  ['drift reported by the component', 'console.error("DRIFT index.html"); process.exit(1);', {}, /DRIFT index\.html/],
  ['a component that exits 0 without saying OK', 'export {};', {}, /component did not run/],
  ['an HTML page served in place of the component', '<!doctype html><h1>hi</h1>', {}, /SyntaxError/],
  ['a component killed by a signal', 'process.kill(process.pid, "SIGKILL");', {}, /./],
  ['HTTP 404 for the component', ECHO, { status: 404 }, /cannot fetch .*HTTP 404/],
  ['no network', ECHO, { offline: true }, /fetch failed/],
]) {
  test(`chrome check: ${name} exits 1`, () => {
    const r = wrapper(component, opts);
    assert.equal(r.code, 1);
    assert.match(r.err, says);
  });
}

test('BUG: works from a checkout whose path contains a space',
  { todo: 'uses URL.pathname (stays %20-encoded) instead of fileURLToPath' }, () => {
    const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'chrome test ')));
    try {
      const script = path.join(dir, 'scripts/dawn-chrome.mjs');
      fs.mkdirSync(path.dirname(script));
      fs.copyFileSync(path.join(ROOT, 'scripts/dawn-chrome.mjs'), script);
      assert.ok(wrapper(ECHO, { script }).out.includes(JSON.stringify(['check', dir])));
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
