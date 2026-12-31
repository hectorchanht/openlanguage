// The learner core: one record of what a learner knows, what is due and how much help they still need.
// It knows nothing about songs or languages. An item is any id plus the data needed to show it again, so
// OpenAcademy can run on the same file (ruling 2026-11-20: one engine, two doors, one learner model).
// Scheduling is FSRS (ts-fsrs). Every function returns a new record; the caller stores it.
import { createEmptyCard, fsrs, Rating } from './vendor/ts-fsrs.js';

export const STORE_KEY = 'dawn-learner-v1';
const scheduler = fsrs({ enable_fuzz: false, enable_short_term: false });
const DATES = ['due', 'last_review'];

export const emptyRecord = () => ({ v: 1, items: {}, pins: {} });

const isObject = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
const count = (x) => Number.isFinite(x) && x >= 0;

function cleanCard(c) {
  if (!isObject(c)) return null;
  const card = { ...c };
  for (const k of DATES) if (card[k] != null) { card[k] = new Date(card[k]); if (Number.isNaN(+card[k])) return null; }
  return card.due && [card.stability, card.difficulty, card.reps, card.lapses, card.state].every(count) ? card : null;
}

/** Stored text → a record. A broken item is dropped, never the whole record. */
export function parseRecord(text) {
  let raw;
  try { raw = JSON.parse(text ?? ''); } catch { return emptyRecord(); }
  if (!isObject(raw) || raw.v !== 1) return emptyRecord();
  const out = emptyRecord();
  if (isObject(raw.pins)) for (const [k, v] of Object.entries(raw.pins)) if (typeof v === 'string') out.pins[k] = v;
  if (isObject(raw.items)) for (const [id, it] of Object.entries(raw.items)) {
    const card = cleanCard(it?.card);
    if (card && isObject(it.data)) out.items[id] = { data: it.data, card, wins: count(it.wins) ? it.wins : 0, streak: count(it.streak) ? it.streak : 0, ms: count(it.ms) ? it.ms : 0, firstPassMs: count(it.firstPassMs) ? it.firstPassMs : null };
  }
  return out;
}

const put = (r, id, item) => ({ ...r, items: { ...r.items, [id]: item } });

/** Start tracking an item (or refresh what is shown for it). Its schedule is untouched. */
export function meet(r, id, data, now) {
  const it = r.items[id];
  return put(r, id, it ? { ...it, data } : { data, card: createEmptyCard(new Date(now)), wins: 0, streak: 0, ms: 0, firstPassMs: null });
}

/** Practice time, for the one metric that matters: minutes from first listen to first pass. */
export const addTime = (r, id, ms) => (r.items[id] && ms > 0 ? put(r, id, { ...r.items[id], ms: r.items[id].ms + ms }) : r);

export const isDue = (item, now) => item.card.reps === 0 || +item.card.due <= now;

function rate(item, rating, now) {
  return { ...item, card: scheduler.next(item.card, new Date(now), rating).card };
}

/**
 * One attempt at an item. `need` passes in a row = the item is recalled. Only a due item is rescheduled:
 * extra practice never pushes the next review away. A miss costs the streak and nothing else.
 * Returns { record, event }: 'recalled' | 'pass' | 'miss'.
 */
export function attempt(r, id, passed, need, now) {
  const it = r.items[id];
  if (!it) throw new Error(`attempt on an item that was never met: ${id}`);
  if (!passed) return { record: put(r, id, { ...it, streak: 0 }), event: 'miss' };
  const streak = it.streak + 1;
  if (streak < need) return { record: put(r, id, { ...it, streak }), event: 'pass' };
  const due = isDue(it, now);
  const next = { ...(due ? rate(it, Rating.Good, now) : it), streak: 0, wins: it.wins + (due ? 1 : 0), firstPassMs: it.firstPassMs ?? it.ms };
  return { record: put(r, id, next), event: 'recalled' };
}

/** The learner says it is gone: review again soon, and one step of help comes back. */
export function forget(r, id, now) {
  const it = r.items[id];
  return put(r, id, { ...rate(it, Rating.Again, now), streak: 0, wins: Math.max(0, it.wins - 1) });
}

/** How much help to show: 0 = all, 1 = less, 2 = none. It fades with proven recall, not with time. */
export const helpLevel = (item) => Math.min(2, item?.wins ?? 0);

/** Items to review now, the longest overdue first. Items met but never recalled are not reviews yet. */
export function dueItems(r, now) {
  return Object.entries(r.items).filter(([, it]) => it.card.reps > 0 && isDue(it, now))
    .sort(([, a], [, b]) => a.card.due - b.card.due).map(([id, it]) => ({ id, ...it }));
}

export const pin = (r, word, reading) => ({ ...r, pins: { ...r.pins, [word]: reading } });
