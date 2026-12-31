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
