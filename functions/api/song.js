// GET /api/song?id=<song id> → { lrc, audio, backup }
// `audio` is the source's own signed link (it expires, so it is never cached); `backup` plays through OpenMusic.
import { ask, door, isSongId, json } from './_openmusic.js';

export const onRequestGet = door(async ({ request }) => {
  const id = new URL(request.url).searchParams.get('id');
  if (!isSongId(id)) return json({ error: 'bad-id' }, 400);
  const [lyric, stream] = await Promise.allSettled([
    ask(`/netease/lrc?id=${id}`).then((r) => (r.ok ? r.text() : Promise.reject(new Error(`lyrics answered ${r.status}`)))),
    ask(`/stream-url?source=netease&id=${id}`).then((r) => r.json()),
  ]);
  if (lyric.status === 'rejected') throw lyric.reason;
  const url = stream.status === 'fulfilled' ? stream.value?.url : null;
  return json({
    lrc: /\[\d{1,2}:\d{1,2}/.test(lyric.value) ? lyric.value : '',
    audio: typeof url === 'string' && url.startsWith('https://') ? url : null,
    backup: `https://openmusic.lol/api/netease/url?id=${id}`,
  });
});
