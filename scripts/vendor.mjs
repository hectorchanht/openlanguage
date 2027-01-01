#!/usr/bin/env node
// The engines OpenLanguage reuses, built from pinned sources into app/vendor/. Never edit those files.
//   node scripts/vendor.mjs sync              rebuild app/vendor/ from the pins below
//   node scripts/vendor.mjs check             the committed files are what sync wrote (offline)
//   node scripts/vendor.mjs check --upstream  also: OpenMusic main still has the pinned text (weekly CI)
// To take a newer OpenMusic engine: set OPENMUSIC to its commit, run sync, run `npm test`.
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import module from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const OUT = fileURLToPath(new URL('../app/vendor/', import.meta.url));
const OPENMUSIC = '44fdeea3457a5b5bbcbf1f3cab9100cb952850cf';
const raw = (ref, f) => `https://raw.githubusercontent.com/hectorchanht/openmusic/${ref}/src/lib/services/${f}`;
const NPM = [
  { out: 'ts-fsrs.js', pkg: 'ts-fsrs@5.4.2', file: 'dist/index.mjs', licence: 'MIT' },
  { out: 's2t-char.json', pkg: 'tongwen-dict@1.0.2', file: 'dist/s2t-char.min.json', licence: 'MIT' },
  { out: 's2t-phrase.json', pkg: 'tongwen-dict@1.0.2', file: 'dist/s2t-phrase.min.json', licence: 'MIT' },
  { out: 'wanakana.js', pkg: 'wanakana@5.3.1', file: 'esm/index.js', licence: 'MIT' },
];
const SHARED = [
  { out: 'lrc.js', file: 'lrc.ts' },
  { out: 'lyric-chars.js', file: 'lyric-chars.ts' },
  { out: 'furigana.js', file: 'furigana.ts' },
  { out: 'words.json', file: 'furigana/words.json' },
  { out: 'kanji.json', file: 'furigana/kanji.json' },
  { out: 'variants.json', file: 'furigana/variants.json' },
  { out: 'rate-limit.js', file: '../proxy/rate-limit.ts' },
];
const md5 = (b) => createHash('md5').update(b).digest('hex');

async function text(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url} answered ${r.status}`);
  return r.text();
}

/** TypeScript to browser JS: types blanked in place, sibling imports get their extension. */
export function toJs(src) {
  return module.stripTypeScriptTypes(src)
    .replace(/(from\s+['"]\.\/[\w-]+)(['"])/g, '$1.js$2')
    .replace(/[ \t]+$/gm, '');
}

async function sync() {
  fs.mkdirSync(OUT, { recursive: true });
  const files = {}, sources = {};
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'vendor-'));
  try {
    for (const n of NPM) {
      const tgz = execFileSync('npm', ['pack', n.pkg, '--silent'], { cwd: tmp, encoding: 'utf8' }).trim();
      const body = execFileSync('tar', ['xzOf', path.join(tmp, tgz), `package/${n.file}`], { encoding: 'utf8', maxBuffer: 1e8 });
      files[n.out] = n.out.endsWith('.json') ? body : `// ${n.pkg} (${n.licence}), ${n.file}, unmodified. Built by scripts/vendor.mjs.\n` + body.replace(/\n?\/\/# sourceMappingURL=.*\s*$/, '\n');
    }
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
  for (const s of SHARED) {
    const src = await text(raw(OPENMUSIC, s.file));
    sources[s.file] = md5(src);
    files[s.out] = s.out.endsWith('.json') ? src : `// hectorchanht/openmusic src/lib/services/${s.file} at ${OPENMUSIC.slice(0, 8)}, types removed. Built by scripts/vendor.mjs.\n` + toJs(src);
  }
  for (const [f, body] of Object.entries(files)) fs.writeFileSync(OUT + f, body);
  const manifest = { openmusic: OPENMUSIC, npm: [...new Set(NPM.map((n) => `${n.pkg} (${n.licence})`))], sources, files: Object.fromEntries(Object.entries(files).map(([f, b]) => [f, md5(b)])) };
  fs.writeFileSync(OUT + 'manifest.json', JSON.stringify(manifest, null, 2) + '\n');
  console.log(`vendor: wrote ${Object.keys(files).length} files`);
}

async function check(upstream) {
  const m = JSON.parse(fs.readFileSync(OUT + 'manifest.json', 'utf8'));
  const bad = [];
  if (m.openmusic !== OPENMUSIC) bad.push('the pin changed without `sync`');
  for (const [f, sum] of Object.entries(m.files)) if (md5(fs.readFileSync(OUT + f)) !== sum) bad.push(`${f} was edited by hand`);
  if (upstream) for (const s of SHARED) if (md5(await text(raw('main', s.file))) !== m.sources[s.file]) bad.push(`OpenMusic main has a newer ${s.file}: move the pin, sync, test`);
  for (const b of bad) console.error('vendor: ' + b);
  if (!bad.length) console.log('vendor: OK');
  return bad.length ? 1 : 0;
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv[2] === 'sync') await sync();
  else process.exitCode = await check(process.argv.includes('--upstream'));
}
