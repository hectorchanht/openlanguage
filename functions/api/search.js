// GET /api/search?q=<title, artist or a line>&from=netease|qq → { songs: [{ id, title, artist, cover, seconds }] }
// One source per call: QQ answers a second or two later than Netease, and neither should wait for the other.
import { ask, door, isSongId, json } from './_openmusic.js';

const LIMIT = 12;
const https = (u) => (typeof u === 'string' && /^https?:\/\//.test(u) ? u.replace(/^http:/, 'https:') : null);
const SOURCES = {
  netease: { path: (q) => `/netease/search?id=${q}&limit=${LIMIT}`, song: (r) => ({ id: String(r.id), title: r.name || '?', artist: r.artist || '', cover: https(r.pic), seconds: Number(r.duration) || 0 }) },
  qq: { path: (q) => `/qq/search?msg=${q}`, song: (r) => ({ id: `qq:${r.song_mid}`, title: r.song_title || '?', artist: r.singer_name || '', cover: null, seconds: 0 }) },
};

export const onRequestGet = door(async ({ request }) => {
  const p = new URL(request.url).searchParams, q = (p.get('q') ?? '').trim().slice(0, 100), from = p.get('from') ?? 'netease';
  if (!Object.hasOwn(SOURCES, from)) return json({ error: 'bad-request' }, 400);
  if (!q) return json({ songs: [] });
  const { path, song } = SOURCES[from], res = await ask(path(encodeURIComponent(q)));
  const rows = res.ok ? await res.json() : null;
  if (!Array.isArray(rows)) throw new Error(`${from} search answered ${res.status}`);
  const songs = rows.filter(Boolean).map(song).filter((s) => isSongId(s.id)).slice(0, LIMIT);
  return json({ songs }, 200, songs.length ? 'public, max-age=300' : 'no-store');
});
