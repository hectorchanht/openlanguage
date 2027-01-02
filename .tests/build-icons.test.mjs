// scripts/build-icons.mjs as a command: test/icons.test.mjs checks draw() and the pixels,
// but its decoder skips checksums and nothing ran the PNG writer. A bad CRC or header is
// an icon no browser will show. Runs in a temp copy; the committed icons are not touched.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { inflateSync } from 'node:zlib';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const NAMES = ['apple-touch-icon.png', 'icon-192.png', 'icon-512.png', 'icon-512-maskable.png', 'favicon-32.png'];

// Bitwise CRC-32, on purpose not the one under test.
function crc(buf) {
  let c = 0xffffffff;
  for (const b of buf) for (let k = 0; k < 8; k++) c = ((c ^ (b >> k)) & 1) ? (c >>> 1) ^ 0xedb88320 : c >>> 1;
  return (c ^ 0xffffffff) >>> 0;
}

function png(buf, name) {
  assert.equal(buf.toString('hex', 0, 8), '89504e470d0a1a0a', name);
  const chunks = [];
  for (let o = 8; o < buf.length;) {
    const n = buf.readUInt32BE(o);
    chunks.push([buf.toString('latin1', o + 4, o + 8), buf.subarray(o + 8, o + 8 + n)]);
    assert.equal(buf.readUInt32BE(o + 8 + n), crc(buf.subarray(o + 4, o + 8 + n)), `${name}: bad checksum in ${chunks.at(-1)[0]}`);
    o += n + 12;
  }
  assert.equal(chunks[0][0], 'IHDR', name);
  assert.equal(chunks.at(-1)[0], 'IEND', name);
  const head = chunks[0][1];
  return {
    w: head.readUInt32BE(0), h: head.readUInt32BE(4), format: [...head.subarray(8)],
    raw: inflateSync(Buffer.concat(chunks.filter(([t]) => t === 'IDAT').map(([, d]) => d))),
  };
}

test('icons: the checksum helper matches the PNG spec IEND value', () => {
  assert.equal(crc(Buffer.from('IEND')), 0xae426082);
});

test('icons: every committed PNG has valid checksums', () => {
  for (const f of [...NAMES, 'og.png']) png(fs.readFileSync(path.join(ROOT, f)), f);
});

test('icons: the command writes the favicon and five valid PNGs with the committed pixels', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'build icons-')); // a space, as in a real checkout path
  try {
    fs.mkdirSync(path.join(dir, 'scripts'));
    const script = path.join(dir, 'scripts/build-icons.mjs');
    fs.copyFileSync(path.join(ROOT, 'scripts/build-icons.mjs'), script);
    // The script writes only when argv[1] is its real path; macOS temp dirs are symlinks.
    const r = spawnSync(process.execPath, [fs.realpathSync(script)], { encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    assert.deepEqual(fs.readdirSync(dir).filter((f) => f !== 'scripts').sort(), [...NAMES, 'favicon.svg', 'favicon.ico'].sort());
    assert.equal(fs.readFileSync(path.join(dir, 'favicon.svg'), 'utf8'), fs.readFileSync(path.join(ROOT, 'favicon.svg'), 'utf8'));
    for (const f of NAMES) {
      const made = png(fs.readFileSync(path.join(dir, f)), f);
      const kept = png(fs.readFileSync(path.join(ROOT, f)), f);
      assert.deepEqual(made.format, [8, 2, 0, 0, 0], `${f}: 8-bit RGB, not interlaced`);
      assert.equal(made.raw.length, made.h * (made.w * 3 + 1), f);
      assert.deepEqual([made.w, made.h], [kept.w, kept.h], f);
      assert.ok(made.raw.equals(kept.raw), `${f}: pixels differ from the committed file`);
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
