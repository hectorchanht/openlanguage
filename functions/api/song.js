// GET /api/song?id=<song id> → { lrc, audio, backup, seconds }
// `audio` is the source's own signed link (it expires, so it is never cached); `backup` plays through OpenMusic.
import { ask, door, isSongId, json } from './_openmusic.js';

const text = async (r) => { if (!r.ok) throw new Error(`lyrics answered ${r.status}`); return r.text(); };
const link = (p) => p.then((r) => r.json()).then((b) => b?.url).catch(() => null);

async function netease(id) {
  const [lrc, audio] = await Promise.all([ask(`/netease/lrc?id=${id}`).then(text), link(ask(`/stream-url?source=netease&id=${id}`))]);
  return { lrc, audio, backup: `https://openmusic.lol/api/netease/url?id=${id}`, seconds: 0 };
}

/** QQ's link is found by title and singer, so it has to wait for the details. */
async function qq(mid) {
  const d = JSON.parse(await ask(`/qq/detail?mid=${mid}`).then(text));
  if (typeof d?.song_title !== 'string') throw new Error('qq detail changed');
  const audio = await link(ask(`/jbsou/resolve?${new URLSearchParams({ type: 'qq', id: mid, title: d.song_title, artist: d.singer_name ?? '' })}`));
  return { lrc: d.song_lyric ?? '', audio, backup: null, seconds: Number(d.song_play_time) || 0 };
}

export const onRequestGet = door(async ({ request }) => {
  const id = new URL(request.url).searchParams.get('id');
  if (!isSongId(id)) return json({ error: 'bad-id' }, 400);
  const s = await (id.startsWith('qq:') ? qq(id.slice(3)) : netease(id));
  return json({ ...s, lrc: /\[\d{1,2}:\d{1,2}/.test(s.lrc) ? s.lrc : '', audio: typeof s.audio === 'string' && s.audio.startsWith('https://') ? s.audio : null });
});
