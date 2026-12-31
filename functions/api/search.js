// GET /api/search?q=<title, artist or a line> → { songs: [{ id, title, artist, cover, seconds }] }
import { ask, door, isSongId, json } from './_openmusic.js';

const LIMIT = 12;
const https = (u) => (typeof u === 'string' && /^https?:\/\//.test(u) ? u.replace(/^http:/, 'https:') : null);

export const onRequestGet = door(async ({ request }) => {
  const q = (new URL(request.url).searchParams.get('q') ?? '').trim().slice(0, 100);
  if (!q) return json({ songs: [] });
  const res = await ask(`/netease/search?id=${encodeURIComponent(q)}&limit=${LIMIT}`);
  const rows = res.ok ? await res.json() : null;
  if (!Array.isArray(rows)) throw new Error(`search answered ${res.status}`);
  const songs = rows.filter((r) => isSongId(String(r?.id))).slice(0, LIMIT)
    .map((r) => ({ id: String(r.id), title: r.name || '?', artist: r.artist || '', cover: https(r.pic), seconds: Number(r.duration) || 0 }));
  return json({ songs }, 200, songs.length ? 'public, max-age=300' : 'no-store');
});
