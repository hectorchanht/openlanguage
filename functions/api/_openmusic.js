// The one door from OpenLanguage to the OpenMusic API. Server to server, so OpenMusic's credentialed CORS
// list stays as it is. Only the fixed paths below are ever asked; nothing a visitor sends becomes a host.
const BASE = 'https://openmusic.lol/api';
const TIMEOUT_MS = 12_000;

export const ask = (path, init = {}) => fetch(BASE + path, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) });

export const json = (body, status = 200, cache = 'no-store') =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': cache, 'x-content-type-options': 'nosniff' } });

/** Runs a handler; an upstream that is down, slow or changed answers 502 with a name the page can explain. */
export const door = (handler) => async (ctx) => {
  try { return await handler(ctx); } catch (e) {
    console.error('openmusic:', e?.name, e?.message);
    return json({ error: 'openmusic-unreachable' }, 502);
  }
};

export const isSongId = (id) => /^\d{1,15}$/.test(id ?? '');
