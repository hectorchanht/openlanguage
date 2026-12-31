// Are the live /api/* answers still what the page needs? Run by .github/workflows/watch.yml; no install.
//   node .tests/watch.mjs [base URL]     exit 1 = something a learner needs is broken
// openmusic.lol has Cloudflare's Bot Fight Mode on, which judges the visitor's address even through our Functions.
// An address it challenges (every GitHub runner, some VPNs) cannot check the music: those lines say "not checked".
const BASE = process.argv[2] ?? 'https://openlanguage.dawnstudio.app';
const FOUNDING = '3396263335', QQ = 'qq:003OUlho2HcRHC';
const need = (ok, why) => { if (!ok) throw new Error(why); };
const get = async (path, init) => { const res = await fetch(BASE + path, { ...init, signal: AbortSignal.timeout(25_000) }); return { status: res.status, body: await res.json().catch(() => null), at: res.headers.get('cf-ray')?.split('-')[1] }; };
const ok = async (path, init) => { const r = await get(path, init); need(r.status === 200, `${path.split('?')[0]} answered ${r.status} at ${r.at} (${r.body?.why ?? r.body?.error ?? 'no reason'})`); return r.body; };
async function plays(song) {
  need(/\[\d\d:\d\d/.test(song.lrc), 'no timed lyrics');
  const tried = await Promise.all([song.audio, song.backup].filter(Boolean).map((u) => fetch(u, { headers: { range: 'bytes=0-999' }, signal: AbortSignal.timeout(25_000) }).then((r) => r.ok && /audio|octet/.test(r.headers.get('content-type')), () => false)));
  need(tried.includes(true), 'no link plays');
}
const OPENMUSIC_FREE = new Set(['the account door is open']);
const challenged = await fetch('https://openmusic.lol/api/auth/session', { signal: AbortSignal.timeout(25_000) }).then((r) => r.headers.get('cf-mitigated') === 'challenge', () => false);
const CHECKS = {
  'search finds the founding song': async () => need((await ok('/api/search?q=' + encodeURIComponent('ロストライン 茉ひる'))).songs.some((s) => s.id === FOUNDING), 'not in the results'),
  'QQ search answers': async () => need((await ok('/api/search?from=qq&q=' + encodeURIComponent('告白气球 周杰伦'))).songs.length > 0, 'no rows'),
  'the founding song has lines and plays': async () => plays(await ok('/api/song?id=' + FOUNDING)),
  'a QQ song has lines and plays': async () => plays(await ok('/api/song?id=' + QQ)),
  'a line gets a meaning': async () => need((await ok('/api/gloss', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: '空が見える', to: 'en' }) })).text, 'empty'),
  'the account door is open': async () => need((await ok('/api/account')).user === null, 'a stranger is signed in'),
  'a made-up session is refused, and OpenMusic is asked': async () => need((await get('/api/learner', { headers: { cookie: '__Host-dawn-learner=' + '0'.repeat(64) } })).status === 401, 'not 401'),
};
const results = await Promise.all(Object.entries(CHECKS).map(async ([name, run]) => {
  if (challenged && !OPENMUSIC_FREE.has(name)) return [name, null, true];
  for (let i = 0; ; i++) { // one bad moment upstream is not an outage
    try { await run(); return [name, null]; } catch (e) { if (i === 2) return [name, e.message]; await new Promise((f) => setTimeout(f, 8000)); }
  }
}));
const CI = process.env.GITHUB_ACTIONS;
for (const [name, why, skipped] of results) console.log(skipped ? `${CI ? '::warning title=not checked::' : 'not checked: '}${name}: OpenMusic challenges this address` : why ? `${CI ? '::error title=watch::' : 'FAIL '}${name}: ${why}` : `ok   ${name}`);
process.exitCode = results.some(([, why]) => why) ? 1 : 0;
