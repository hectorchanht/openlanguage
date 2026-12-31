// What the site serves: functions/_middleware.js answers 404 for every path that is not
// on the allowlist in _routes.json. The dawn-publish CI job checks the file list and the
// live site; nothing here ran the middleware itself. Offline, stdlib only.
//
//   node --test .tests/*.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const ROUTES = JSON.parse(read('_routes.json'));
const CONFIG = JSON.parse(read('dawn-publish.json'));
const SITE = 'https://' + CONFIG.host;
const HTML = read('index.html');

// Cloudflare's bundler accepts a bare JSON import and Node does not, so inline the two.
async function middleware(routes = ROUTES, config = CONFIG) {
  let src = read('functions/_middleware.js');
  for (const [name, file, value] of [['routes', '../_routes.json', routes], ['config', '../dawn-publish.json', config]]) {
    const line = `import ${name} from '${file}';`;
    assert.ok(src.includes(line), `middleware no longer has: ${line}`);
    src = src.replace(line, () => `const ${name} = ${JSON.stringify(value)};`);
  }
  return import('data:text/javascript,' + encodeURIComponent(src));
}

async function ask(mod, pathname, method = 'GET') {
  const assets = [];
  const res = await mod.onRequest({
    request: new Request(SITE + pathname, { method }),
    env: { ASSETS: { fetch: async (u) => { assets.push(new URL(u.url ?? u).pathname); return new Response('NOT FOUND PAGE'); } } },
    next: async () => new Response('SERVED'),
  });
  return { res, assets, body: await res.text() };
}

const mod = await middleware();

test('publish: repo-only files answer 404 with the not-found page, not the file', async () => {
  for (const p of ['/README.md', '/README.en.md', '/_routes.json', '/dawn-publish.json', '/functions/_middleware.js',
    '/scripts/build-icons.mjs', '/test/icons.test.mjs', '/.smoke/check-site.py', '/.tests/publish.test.mjs',
    '/.github/workflows/smoke.yml', '/.planning/audits/', '/.git/config', '/no-such-page']) {
    const { res, assets, body } = await ask(mod, p);
    assert.equal(res.status, 404, p);
    assert.equal(body, 'NOT FOUND PAGE', p);
    assert.deepEqual(assets, ['/404'], p);
  }
});

test('publish: spelling tricks do not open a repo-only file', async () => {
  for (const p of ['/README.md/', '/README.md.html', '/README%2Emd', '/readme.md', '//README.md', '/og.png/../README.md',
    '/README.md?x=/og.png', '/README.md/index.html', '/functions/', '/scripts/index', '/og.png.bak', '/og.png/x']) {
    assert.equal((await ask(mod, p)).res.status, 404, p);
  }
});

test('publish: allowlisted paths, and the spellings Pages redirects from, are served', async () => {
  for (const p of [...ROUTES.exclude, '/index.html', '/index', '/404.html', '/404/', '/?utm=x']) {
    const { body, assets } = await ask(mod, p);
    assert.equal(body, 'SERVED', p);
    assert.deepEqual(assets, [], p);
  }
});

test('publish: the 404 is never cached and carries the safety headers', async () => {
  const { headers } = (await ask(mod, '/nope')).res;
  assert.equal(headers.get('cache-control'), 'no-store');
  assert.equal(headers.get('x-content-type-options'), 'nosniff');
  assert.match(headers.get('content-type'), /^text\/html; charset=utf-8$/);
  assert.equal(headers.get('referrer-policy'), 'strict-origin-when-cross-origin');
});

test('publish: HEAD gets the 404 without a body; POST is refused too', async () => {
  const head = await ask(mod, '/README.md', 'HEAD');
  assert.equal(head.res.status, 404);
  assert.equal(head.res.body, null);
  assert.equal((await ask(mod, '/README.md', 'POST')).res.status, 404);
});

test('publish: a trailing * is a prefix rule, and "functions" paths reach their handler', async () => {
  const m = await middleware({ exclude: ['/', '/assets/*'] }, { functions: ['/api/*', '/go'] });
  for (const p of ['/assets/a.png', '/assets/', '/api/x', '/go']) assert.equal((await ask(m, p)).body, 'SERVED', p);
  for (const p of ['/x/assets/a.png', '/x/api/y', '/gone', '/api']) assert.equal((await ask(m, p)).res.status, 404, p);
});

test('publish: every local file the pages point at is on the allowlist', () => {
  const refs = new Set(JSON.parse(read('site.webmanifest')).icons.map((i) => i.src));
  for (const html of [HTML, read('404.html')]) {
    for (const [, u] of html.matchAll(/\b(?:href|src|content)="((?:https?:\/)?\/[^"]*)"/g)) {
      const url = new URL(u, SITE);
      if (url.origin === SITE) refs.add(url.pathname);
    }
  }
  assert.ok(refs.size >= 7, [...refs].join(' '));
  for (const p of refs) assert.ok(ROUTES.exclude.includes(p), `${p} is used but answers 404`);
});

test('publish: every allowlisted path has a file behind it', () => {
  for (const p of ROUTES.exclude) {
    if (p.endsWith('/*')) { // a folder published whole: it must exist and hold files
      assert.ok(fs.readdirSync(path.join(ROOT, p.slice(1, -2))).length, p);
      continue;
    }
    const f = p === '/' ? 'index.html' : p.slice(1);
    assert.ok([f, f + '.html'].some((x) => fs.existsSync(path.join(ROOT, x))), p);
  }
  assert.deepEqual(ROUTES.include, ['/*'], 'the middleware must see every other path');
});

test('indexing: robots.txt, sitemap.xml and the canonical link name the same published site', () => {
  const canonical = HTML.match(/<link rel="canonical" href="([^"]+)">/)[1];
  assert.equal(canonical, SITE + '/');
  const robots = read('robots.txt');
  assert.match(robots, /^User-agent: \*$/m);
  assert.doesNotMatch(robots, /^Disallow: *\S/m);
  assert.equal(robots.match(/^Sitemap: (.+)$/m)[1], SITE + '/sitemap.xml');
  const locs = [...read('sitemap.xml').matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
  assert.ok(locs.includes(canonical));
  for (const l of locs) {
    assert.equal(new URL(l).origin, SITE);
    assert.ok(ROUTES.exclude.includes(new URL(l).pathname), `${l} is in the sitemap but answers 404`);
  }
  assert.doesNotMatch(HTML, /<meta name="robots"[^>]*noindex/);
});
