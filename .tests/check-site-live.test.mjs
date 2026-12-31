// Tests for the LIVE half of the deploy gate (.smoke/check-site.py): what the daily
// CI run uses to notice that the deployed site broke with no push. The committed site
// is served from 127.0.0.1 and one thing is broken per case, so no internet is needed.
//
//   node --test .tests/*.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const GATE = path.join(ROOT, '.smoke/check-site.py');
const FILES = fs.readdirSync(ROOT).filter((f) => /\.(html|png|ico|svg|webmanifest)$/.test(f));
const PROD = 'https://openlanguage.dawnstudio.app';

// spawn, not spawnSync: the server answering the gate lives in this process
function gate(args) {
  return new Promise((resolve, reject) => {
    const env = { ...process.env, CHECK_SITE_CHROME: 'none', NO_PROXY: '127.0.0.1', no_proxy: '127.0.0.1' };
    const c = spawn('python3', [GATE, '--json', ...args], { env });
    let out = '', err = '';
    c.stdout.on('data', (d) => { out += d; });
    c.stderr.on('data', (d) => { err += d; });
    c.on('error', reject);
    c.on('close', (code) => {
      try { resolve({ code, ...JSON.parse(out) }); } catch { reject(new Error(`exit ${code}: ${err || out}`)); }
    });
  });
}
const failed = (target) => target.checks.filter((c) => !c.pass).map((c) => c.check);

// Serve the site with its own URL rewritten to the local origin. `override` maps a
// path to a status, a body, or a handler.
async function serve(override, run) {
  const hits = [];
  const server = http.createServer((req, res) => {
    hits.push({ url: req.url, ua: req.headers['user-agent'] });
    const o = override[req.url];
    if (typeof o === 'function') return o(req, res);
    if (typeof o === 'number') return res.writeHead(o).end();
    const f = req.url === '/' ? 'index.html' : req.url.slice(1);
    if (o === undefined && !FILES.includes(f)) return res.writeHead(404).end();
    const body = o ?? fs.readFileSync(path.join(ROOT, f));
    res.end(f === 'index.html' ? String(body).replaceAll(PROD, origin) : body);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const origin = `http://127.0.0.1:${server.address().port}`;
  try { return await run(origin, hits); } finally {
    server.closeAllConnections?.();
    await new Promise((r) => server.close(r));
  }
}

test('live gate: the site as committed passes, and every asset is really requested', async () => {
  await serve({}, async (origin, hits) => {
    const r = await gate(['--live', origin]); // no trailing slash: the gate adds it
    assert.equal(r.code, 0);
    assert.deepEqual(r.targets.map((t) => [t.target, failed(t)]), [['live:' + origin, []]]);
    const urls = hits.map((h) => h.url);
    for (const u of ['/', '/og.png', '/favicon.svg', '/favicon.ico', '/apple-touch-icon.png', '/site.webmanifest']) {
      assert.ok(urls.includes(u), `${u} was not checked`);
    }
    assert.ok(hits.every((h) => h.ua.startsWith('dawn-check-site/')));
  });
});

for (const [name, override, want] of [
  ['an icon that 404s', { '/favicon.svg': 404 }, ['assets']],
  ['an asset that 500s', { '/site.webmanifest': 500 }, ['assets']],
  ['an asset whose connection drops', { '/favicon.ico': (req) => req.socket.destroy() }, ['assets']],
  ['an og image that 404s', { '/og.png': 404 }, ['og']],
  ['an og image replaced by an HTML page with status 200', { '/og.png': '<!doctype html><h1>Not found</h1>' }, ['og']],
  ['a parked page with status 200', { '/': '<!doctype html><title>x</title><p>Domain parked' }, ['text', 'goal', 'roadmap', 'lang', 'og']],
]) {
  test(`live gate: ${name} fails with exit 1`, async () => {
    await serve(override, async (origin) => {
      const r = await gate(['--live', origin + '/']);
      assert.equal(r.code, 1);
      assert.equal(r.pass, false);
      assert.deepEqual(failed(r.targets[0]), want);
    });
  });
}

for (const [name, home] of [
  ['returns 500', 500],
  ['returns 404', 404],
  ['drops the connection', (req) => req.socket.destroy()],
]) {
  test(`live gate: a homepage that ${name} is a load failure, exit 2`, async () => {
    await serve({ '/': home }, async (origin) => {
      const r = await gate(['--live', origin + '/']);
      assert.equal(r.code, 2);
      assert.deepEqual(failed(r.targets[0]), ['load']);
    });
  });
}

test('live gate: redirects are followed', async () => {
  const move = (req, res) => res.writeHead(301, { location: '/favicon-32.png' }).end();
  await serve({ '/favicon.ico': move }, async (origin) => {
    assert.equal((await gate(['--live', origin + '/'])).code, 0);
  });
});

// CI runs the gate with no --live: the live URL comes from the page's canonical link.
async function repoAndLive(override, run) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'check-live-'));
  try {
    await serve(override, async (origin) => {
      for (const f of FILES) fs.copyFileSync(path.join(ROOT, f), path.join(dir, f));
      const index = path.join(dir, 'index.html');
      fs.writeFileSync(index, fs.readFileSync(index, 'utf8').replaceAll(PROD, origin));
      await run(await gate(['--repo', dir]), origin);
    });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test('live gate: --repo alone also checks the canonical URL', async () => {
  await repoAndLive({}, (r, origin) => {
    assert.equal(r.code, 0);
    assert.equal(r.targets.length, 2);
    assert.equal(r.targets[1].target, `live:${origin}/`);
  });
});

test('live gate: a good repo tree does not hide a broken live site', async () => {
  await repoAndLive({ '/og.png': 404 }, (r) => {
    assert.equal(r.code, 1);
    assert.deepEqual(r.targets.map(failed), [[], ['og']]);
  });
});

// ------------------------------------------------------------------ parsing

function py(expr, input) {
  const code = [
    'import importlib.util, json, sys',
    'sys.dont_write_bytecode = True',
    's = importlib.util.spec_from_file_location("gate", sys.argv[1])',
    'g = importlib.util.module_from_spec(s); s.loader.exec_module(g)',
    'x = json.load(sys.stdin)',
    `print(json.dumps(${expr}))`,
  ].join('\n');
  const r = spawnSync('python3', ['-c', code, GATE], { input: JSON.stringify(input), encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout);
}

test('image size: JPEG and all three WebP kinds are measured; junk is not', () => {
  const riff = (kind, rest) => Buffer.concat([Buffer.from('RIFF\0\0\0\0WEBP' + kind + '\0\0\0\0', 'latin1'), Buffer.from(rest)]);
  const le = (v, n) => Array.from({ length: n }, (_, i) => (v >>> (8 * i)) & 255);
  const samples = {
    // an APP0 segment first, then a progressive SOF2 (height before width)
    jpeg: Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 4, 1, 2, 0xff, 0xc2, 0, 11, 8, 0x02, 0x76, 0x04, 0xb0, 1, 0, 0, 0]),
    vp8x: riff('VP8X', [0, 0, 0, 0, ...le(1199, 3), ...le(629, 3)]),
    vp8: riff('VP8 ', [0, 0, 0, 0x9d, 0x01, 0x2a, ...le(1200, 2), ...le(630, 2)]),
    vp8l: riff('VP8L', [0x2f, ...le(1199 | (629 << 14), 4)]),
    html: Buffer.from('<!doctype html><title>404</title>'),
    empty: Buffer.alloc(0),
  };
  const input = Object.fromEntries(Object.entries(samples).map(([k, b]) => [k, b.toString('hex')]));
  assert.deepEqual(py('{k: g.image_size(bytes.fromhex(v)) for k, v in x.items()}', input), {
    jpeg: [1200, 630], vp8x: [1200, 630], vp8: [1200, 630], vp8l: [1200, 630], html: null, empty: null,
  });
});

test('asset list: every loadable ref once; comments, data URIs and page links are skipped', () => {
  const doc = `
    <!-- <img src="/commented.png"> -->
    <link rel="canonical" href="https://a.test/"><link rel="preconnect" href="https://cdn.test">
    <link rel="stylesheet" href="/a.css"><link rel='icon' href='/i.svg'>
    <script src=/s.js></script><script src="/s.js"></script>
    <img src="data:image/png;base64,AA" srcset="/1x.png 1x, /2x.png 2x">
    <video src="/v.mp4" poster="/p.jpg"></video><a href="/page">x</a><img src="/q.png?a=1&amp;b=2">`;
  assert.deepEqual(py('g.asset_refs(x)', doc),
    ['/a.css', '/i.svg', '/s.js', '/1x.png', '/2x.png', '/v.mp4', '/p.jpg', '/q.png?a=1&b=2']);
});

// ------------------------------------------------------------------ known bug
// `todo`: states the wanted behaviour, fails today without turning the suite red.
// Fix in the canonical dawn-test-kit landing/check-site.py, then re-vendor.

test('BUG: a live asset with a non-ASCII name that loads fine is not reported broken',
  { todo: 'http_get does not percent-encode the URL; urllib raises and it reads as unreachable' }, async () => {
    const home = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8').replace('</main>', '<img src="/歌.png"></main>');
    await serve({ '/': home, [encodeURI('/歌.png')]: 'x' }, async (origin) => {
      assert.deepEqual(failed((await gate(['--live', origin + '/'])).targets[0]), []);
    });
  });
