// GET /api/song?id=<song id>&t=<title>&a=<singer>&d=<seconds> → { lrc, audio, backup, seconds }
// t, a and d are what the page already shows; they find a Netease song elsewhere when Netease gives no link.
// `audio` is the source's own signed link (it expires, so it is never cached); `backup` plays through OpenMusic.
import { ask, door, isSongId, json } from './_openmusic.js';
import { NO_VOICE, plainTitle } from '../../app/versions.js';

const text = async (r) => { if (!r.ok) throw new Error(`lyrics answered ${r.status}`); return r.text(); };
const link = (p) => p.then((r) => r.json()).then((b) => b?.url).catch(() => null);

const RESCUE_MS = 9_000;
const MIN_BYTES_PER_SECOND = 5_000; // 40 kbit/s. A 30 s clip of a whole song falls far below it
const query = (path, params) => ask(`${path}?${new URLSearchParams(params)}`);

/** The same song id through JBSou: the same recording, but for a paid song the file is a 30 s clip. */
async function fromJbsou({ id, title, artist, seconds }) {
  const url = await link(query('/jbsou/resolve', { type: 'netease', id, title, artist }));
  if (!url || !/^https:\/\/[\w.-]+\.music\.126\.net\//.test(url)) return null;
  const r = await fetch(url, { headers: { range: 'bytes=0-0' }, signal: AbortSignal.timeout(RESCUE_MS) });
  await r.body?.cancel();
  const bytes = Number(r.headers.get('content-range')?.split('/')[1]);
  return r.status === 206 && bytes >= seconds * MIN_BYTES_PER_SECOND ? url : null;
}

const singers = (s) => s.normalize('NFKC').toLowerCase().split(/[/&、,]/).map((x) => x.trim()).filter(Boolean);

/** The same recording on Kuwo. The lines are timed to Netease's file, so title, singer and length must all agree. */
async function fromKuwo({ title, artist, seconds }) {
  const { data } = await (await query('/kuwo/search', { name: `${title} ${artist.split('/')[0]}`, page: 1, limit: 10 })).json();
  const want = plainTitle(title), who = singers(artist);
  const row = data.find((r) => plainTitle(r.name.replace(/ by .*$/i, '')) === want && NO_VOICE.test(r.name) === NO_VOICE.test(title)
    && singers(r.artist).some((x) => who.includes(x)) && Math.abs(r.duration - seconds) <= 1.5);
  return row ? (await (await query('/kuwo/detail', { id: row.rid, type: 'song', level: 'standard', format: 'json' })).json()).data.url : null;
}

/** Netease gave no link (its one resolver was dead for every song on 2027-01-01): a whole file from elsewhere, or null. */
async function rescue(song) {
  if (!song.title || !song.artist || !(song.seconds > 0)) return null;
  const [same, kuwo] = [fromJbsou, fromKuwo].map((from) => from(song).catch((e) => { console.error('rescue:', from.name, e?.message); return null; }));
  let timer;
  const late = new Promise((f) => { timer = setTimeout(f, RESCUE_MS, null); });
  return Promise.race([same.then((url) => url ?? kuwo), late]).finally(() => clearTimeout(timer));
}

async function netease(id, about) {
  const [lrc, audio] = await Promise.all([ask(`/netease/lrc?id=${id}`).then(text), link(ask(`/stream-url?source=netease&id=${id}`)).then((url) => url ?? rescue({ id, ...about }))]);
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
  const p = new URL(request.url).searchParams, id = p.get('id'), about = (k) => (p.get(k) ?? '').trim().slice(0, 200);
  if (!isSongId(id)) return json({ error: 'bad-id' }, 400);
  const s = await (id.startsWith('qq:') ? qq(id.slice(3)) : netease(id, { title: about('t'), artist: about('a'), seconds: Number(about('d')) || 0 }));
  return json({ ...s, lrc: /\[\d{1,2}:\d{1,2}/.test(s.lrc) ? s.lrc : '', audio: typeof s.audio === 'string' && s.audio.startsWith('https://') ? s.audio : null });
});
