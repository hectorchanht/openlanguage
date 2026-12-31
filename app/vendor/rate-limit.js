// hectorchanht/openmusic src/lib/services/../proxy/rate-limit.ts at 12ba7710, types removed. Built by scripts/vendor.mjs.
// Fixed-window limits per client for routes that cost us money.
//
// Pages has no rate-limit binding, and the zone has no rate-limit rule (60 parallel calls all passed,
// 2026-12-31), so the count lives here: exact inside one isolate, shared between the isolates of one
// data centre through the edge cache. Two isolates writing at once can lose a few counts; this caps
// what one client can spend, it is not an exact meter.
// No imports, and only erasable types: OpenLanguage vendors this file for its own /api/gloss.













const counts = new Map                ();
const MAX_KEYS = 5000;

/**
 * Take `units` for `client` from every window of `name`. 0 = allowed and counted; otherwise the seconds
 * to wait, and nothing is counted. No client id (local dev) = allowed. Never throws.
 */
export async function takeRate(name        , client                           , units        , windows                   , store              , now = Date.now())                  {
	if (!client || units <= 0) return 0;
	const slots = windows.map(({ seconds, max }) => {
		const slot = Math.floor(now / 1000 / seconds);
		return { max, left: Math.ceil((slot + 1) * seconds - now / 1000), key: `https://rate-limit.internal/${name}/${seconds}/${slot}/${encodeURIComponent(client)}` };
	});
	const shared = await Promise.all(slots.map(({ key }) =>
		store?.match(new Request(key)).then((r) => r?.text()).catch(() => undefined)
	));
	// No await from here until the counts are written: calls side by side must see each other.
	const used = slots.map(({ key }, i) => Math.max(counts.get(key) ?? 0, Number(shared[i]) || 0));
	const full = slots.filter(({ max }, i) => used[i] + units > max);
	if (full.length) return Math.max(...full.map((s) => s.left));
	if (counts.size > MAX_KEYS) counts.clear(); // the shared copies keep the counts
	slots.forEach(({ key }, i) => counts.set(key, used[i] + units));
	await Promise.all(slots.map(({ key, left }) =>
		store?.put(new Request(key), new Response(String(counts.get(key)), { headers: { 'cache-control': `public, max-age=${left}` } })).catch(() => undefined)
	));
	return 0;
}

/** TEST-ONLY: forget this isolate's counts. */
export function resetRates()       {
	counts.clear();
}
