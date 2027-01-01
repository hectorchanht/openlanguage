// The door to OpenMusic (functions/api/): what it asks for, what it hands on, how it fails. Offline.
import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { onRequestGet as search } from '../functions/api/search.js';
import { onRequestGet as song } from '../functions/api/song.js';
import { onRequestPost as gloss } from '../functions/api/gloss.js';

const SITE = 'https://openlanguage.dawnstudio.app';
const realFetch = globalThis.fetch, realError = console.error;
let asked = [];
const upstream = (answer) => {
  console.error = () => {};
  globalThis.fetch = async (url, init) => { asked.push({ url: String(url), init }); return answer(String(url)); };
};
afterEach(() => { globalThis.fetch = realFetch; console.error = realError; asked = []; });

const get = async (fn, path) => { const r = await fn({ request: new Request(SITE + path) }); return { status: r.status, cache: r.headers.get('cache-control'), body: await r.json() }; };
const post = async (body, headers = {}) => { const r = await gloss({ request: new Request(SITE + '/api/gloss', { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body), headers }) }); return { status: r.status, body: await r.json() }; };

test('search: maps songs, upgrades covers to https, drops rows without a real id', async () => {
  upstream(() => Response.json([{ id: '12', name: 'A', artist: 'B', pic: 'http://p/x.jpg', duration: 198 }, { id: 'evil/../x', name: 'C' }, null]));
  const r = await get(search, '/api/search?q=' + encodeURIComponent('空 & 海'));
  assert.deepEqual(r.body.songs, [{ id: '12', title: 'A', artist: 'B', cover: 'https://p/x.jpg', seconds: 198 }]);
  assert.equal(asked[0].url, `https://openmusic.lol/api/netease/search?id=${encodeURIComponent('空 & 海')}&limit=12`);
});

test('search: an empty query asks nobody; an empty result is not cached', async () => {
  upstream(() => Response.json([]));
  assert.deepEqual((await get(search, '/api/search?q=%20')).body, { songs: [] });
  assert.equal(asked.length, 0);
  assert.equal((await get(search, '/api/search?q=x')).cache, 'no-store');
});

test('door: an upstream that is down, slow or changed answers 502, never a fake empty list', async () => {
  for (const answer of [() => { throw new Error('down'); }, () => new Response('x', { status: 500 }), () => Response.json({ message: 'changed' }), () => new Response('<html>')]) {
    upstream(answer);
    const r = await get(search, '/api/search?q=x');
    assert.deepEqual([r.status, r.body.error, r.cache], [502, 'openmusic-unreachable', 'no-store']);
  }
});

test('song: gives lyrics and the direct link, and is never cached', async () => {
  upstream((u) => (u.includes('/lrc') ? new Response('[00:10.00]空') : Response.json({ url: 'https://cdn/x.mp3' })));
  const r = await get(song, '/api/song?id=12');
  assert.deepEqual(r.body, { lrc: '[00:10.00]空', audio: 'https://cdn/x.mp3', backup: 'https://openmusic.lol/api/netease/url?id=12', seconds: 0 });
  assert.equal(r.cache, 'no-store');
});

test('song: no direct link still plays through the backup; untimed text is no lyrics', async () => {
  upstream((u) => { if (u.includes('/lrc')) return new Response('{"error":1}'); throw new Error('down'); });
  const r = await get(song, '/api/song?id=12');
  assert.deepEqual([r.status, r.body.lrc, r.body.audio], [200, '', null]);
});

const LOST = '/api/song?' + new URLSearchParams({ id: '12', t: 'ロストライン', a: '茉ひる/Billy Choi', d: '198' });
const KUWO = { rid: '7', name: 'ロストライン by 茉ひる & Billy Choi', artist: '茉ひる&Billy Choi', duration: 198 };
/** Netease's own resolver is dead; JBSou's file has `bytes`; Kuwo finds `rows`. */
const deadNetease = (bytes, rows) => upstream((u) => {
  if (u.includes('/lrc')) return new Response('[00:10.00]空');
  if (u.includes('/stream-url')) return Response.json({ error: 'unavailable' }, { status: 404 });
  if (u.includes('/jbsou/')) return Response.json({ url: 'https://m702.music.126.net/x.mp3' });
  if (u.includes('.music.126.net/')) return new Response('x', { status: 206, headers: { 'content-range': `bytes 0-0/${bytes}` } });
  if (u.includes('/kuwo/search')) return Response.json({ data: rows });
  if (u.includes('/kuwo/detail?')) return Response.json({ data: { url: `https://car.kuwo.cn/${new URL(u).searchParams.get('id')}.flac` } });
  throw new Error('unexpected ' + u);
});

test('song: no Netease link → the same id through JBSou when that file is the whole song', async () => {
  deadNetease(4_000_000, [KUWO]);
  assert.equal((await get(song, LOST)).body.audio, 'https://m702.music.126.net/x.mp3');
});

test('song: a 30 s clip is not the song; the same recording comes from Kuwo', async () => {
  deadNetease(480_813, [{ ...KUWO, rid: '1', duration: 240 }, { ...KUWO, rid: '2', artist: 'someone' }, { ...KUWO, rid: '3', name: 'ロストライン (伴奏)' }, { ...KUWO, rid: '4', name: 'My Home' }, KUWO]);
  assert.equal((await get(song, LOST)).body.audio, 'https://car.kuwo.cn/7.flac');
});

test('song: with no whole file of the same recording there is no link, never a wrong one; lyrics still come', async () => {
  deadNetease(480_813, [{ ...KUWO, duration: 240 }]);
  const { body } = await get(song, LOST);
  assert.deepEqual([body.audio, body.lrc], [null, '[00:10.00]空']);
});

test('song: a working Netease link asks nobody else, and neither does a song known only by its id', async () => {
  upstream((u) => (u.includes('/lrc') ? new Response('[00:10.00]空') : Response.json({ url: 'https://cdn/x.mp3' })));
  await get(song, LOST);
  assert.equal(asked.length, 2);
  deadNetease(4_000_000, [KUWO]); asked = [];
  assert.equal((await get(song, '/api/song?id=12')).body.audio, null);
  assert.equal(asked.length, 2);
});

test('song: lyrics that could not be fetched are an error, not a song without lyrics', async () => {
  upstream((u) => (u.includes('/lrc') ? new Response('x', { status: 500 }) : Response.json({ url: 'https://cdn/x.mp3' })));
  assert.equal((await get(song, '/api/song?id=12')).status, 502);
});

test('song: only a numeric id reaches OpenMusic', async () => {
  upstream(() => Response.json({}));
  for (const id of ['', '1/../../x', '1&x=2', 'abc', 'qq:', 'qq:../../me/sync', 'qq:0039MnYb0q&x=1', 'joox:0039MnYb0qxYhV']) assert.equal((await get(song, '/api/song?id=' + encodeURIComponent(id))).status, 400, id);
  assert.equal(asked.length, 0);
});

test('gloss: returns the meaning; an untranslated echo is an error, not a meaning', async () => {
  upstream(() => Response.json({ translated: ['天空'], flags: [true] }));
  assert.deepEqual((await post({ text: ' 空 ', to: 'zh-Hant' })).body, { text: '天空' });
  assert.deepEqual(JSON.parse(asked[0].init.body), { lines: ['空'], to: 'zh-Hant' });
  upstream(() => Response.json({ translated: ['空'], flags: [false] }));
  assert.equal((await post({ text: '空', to: 'en' })).status, 502);
});

test('gloss: one visitor gets 40 a minute, and the next visitor is not affected', async () => {
  upstream(() => Response.json({ translated: ['天空'], flags: [true] }));
  const from = (ip) => post({ text: '空', to: 'zh-Hant' }, { 'cf-connecting-ip': ip }).then((r) => r.status);
  const all = await Promise.all(Array.from({ length: 50 }, () => from('203.0.113.1')));
  assert.equal(all.filter((s) => s === 200).length, 40);
  assert.equal(all.filter((s) => s === 429).length, 10);
  assert.equal(asked.length, 40, 'a refused call never reaches OpenMusic');
  assert.equal(await from('203.0.113.2'), 200);
});

test('gloss: other sites, long text and unknown languages are refused before any paid call', async () => {
  upstream(() => Response.json({}));
  assert.equal((await post({ text: '空', to: 'en' }, { origin: 'https://evil.example' })).status, 403);
  for (const bad of ['{', {}, { text: 'x'.repeat(201), to: 'en' }, { text: 'x', to: 'xx' }, { text: 5, to: 'en' }]) assert.equal((await post(bad)).status, 400);
  assert.equal(asked.length, 0);
});

test('search: QQ rows carry their source in the id; an unknown source asks nobody', async () => {
  upstream(() => Response.json([{ song_mid: '0039MnYb0qxYhV', song_title: 'A', singer_name: 'B' }, { song_mid: '../x' }, null]));
  assert.deepEqual((await get(search, '/api/search?q=x&from=qq')).body.songs, [{ id: 'qq:0039MnYb0qxYhV', title: 'A', artist: 'B', cover: null, seconds: 0 }]);
  assert.equal(asked[0].url, 'https://openmusic.lol/api/qq/search?msg=x');
  assert.equal((await get(search, '/api/search?q=x&from=constructor')).status, 400);
  assert.equal(asked.length, 1);
});

test('song: a QQ song gets its lyrics and length from the details and its link by title and singer', async () => {
  const detail = { song_title: 'A & B', singer_name: 'C', song_play_time: 215, song_lyric: '[00:10.00]空' };
  upstream((u) => Response.json(u.includes('/qq/detail') ? detail : { url: 'https://cdn/q.mp3' }));
  assert.deepEqual((await get(song, '/api/song?id=qq:0039MnYb0qxYhV')).body, { lrc: '[00:10.00]空', audio: 'https://cdn/q.mp3', backup: null, seconds: 215 });
  assert.deepEqual(asked.map((a) => a.url), ['https://openmusic.lol/api/qq/detail?mid=0039MnYb0qxYhV', 'https://openmusic.lol/api/jbsou/resolve?type=qq&id=0039MnYb0qxYhV&title=A+%26+B&artist=C']);
  upstream(() => Response.json({ error: 'changed' }));
  assert.equal((await get(song, '/api/song?id=qq:0039MnYb0qxYhV')).status, 502);
});
