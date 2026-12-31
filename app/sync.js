// Keeps this browser's learner record and the one on the Dawn account the same. The browser copy is the working
// one: everything works signed out and offline, and a sync only ever merges (core.js mergeRecords).
// No page and no language in here: OpenAcademy runs the same file against the same API.
import { canonical, emptyRecord, mergeRecords, parseRecord, STORE_KEY } from './core.js';

const OWNER_KEY = 'dawn-learner-owner';
const SETTLE_MS = 3000;
const TRIES = 5;

export class LearnerSync {
  /**
   * `get()` / `set(record)` = the page's record; `onState()` fires when `user`, `state` or `ready` change.
   * state: 'off' (signed out) | 'busy' | 'ok' | 'failed'. `base` = where the API lives.
   */
  constructor({ base = '', get, set, onState = () => {}, storage = globalThis.localStorage }) {
    Object.assign(this, { base, get, set, onState, storage, user: null, state: 'off', ready: false, timer: null, running: null, again: false });
  }

  async call(path, method = 'GET', body) {
    const text = body && JSON.stringify(body);
    // keepalive lets the last save finish while the page closes; browsers allow it for small bodies only
    const res = await fetch(this.base + path, { method, credentials: 'include', headers: text ? { 'content-type': 'application/json' } : {}, body: text, keepalive: method === 'PUT' && text.length < 20_000 });
    const data = await res.json().catch(() => ({}));
    if (!res.ok && res.status !== 409) throw Object.assign(new Error(data.error ?? `status ${res.status}`), { status: res.status });
    return { status: res.status, ...data };
  }

  tell(change) { Object.assign(this, change); this.onState(); }

  /** Once per page: is this browser signed in? */
  async start() {
    try {
      const { user } = await this.call('/api/account');
      this.tell({ user, ready: true });
    } catch { this.tell({ ready: true, state: 'failed' }); return; }
    if (this.user) await this.sync();
  }

  requestCode(email) { return this.call('/api/account', 'POST', { email }); }

  async signIn(email, code) {
    const { user } = await this.call('/api/account', 'POST', { email, code });
    this.tell({ user });
    await this.sync();
  }

  /** Saves first. The record stays in this browser, marked with its owner. Throws if the save failed. */
  async signOut() {
    if (!await this.sync()) throw new Error('not-saved');
    await this.call('/api/account', 'DELETE');
    clearTimeout(this.timer);
    this.tell({ user: null, state: 'off' });
  }

  /** Call after a change; changes close together go up as one. */
  changed() {
    if (!this.user) return;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.sync(), SETTLE_MS);
  }

  /** One run at a time; a call during a run adds one more run after it. Resolves true when everything is saved. */
  sync() {
    if (!this.user) return Promise.resolve(false);
    clearTimeout(this.timer);
    if (this.running) { this.again = true; return this.running; }
    this.tell({ state: 'busy' });
    this.running = (async () => {
      let ok = false;
      try {
        do { this.again = false; await this.exchange(); } while (this.again);
        ok = true;
      } catch (e) {
        if (e.status === 401) this.user = null;
      }
      this.running = null;
      this.tell({ state: ok ? 'ok' : this.user ? 'failed' : 'off' });
      return ok;
    })();
    return this.running;
  }

  async exchange() {
    let theirs = await this.call('/api/learner');
    this.claim(theirs.owner);
    for (let i = 0; i < TRIES; i++) {
      const remote = parseRecord(JSON.stringify(theirs.record)), mine = this.get(), both = mergeRecords(mine, remote), text = canonical(both);
      if (text !== canonical(mine)) this.set(both);
      if (text === canonical(remote)) return;
      const answer = await this.call('/api/learner', 'PUT', { base: theirs.rev, record: both });
      if (answer.status !== 409) return;
      theirs = answer;
    }
    throw new Error('busy');
  }

  /**
   * A record that belongs to another account is put aside under that account's name, never mixed into this one.
   * A record with no owner yet (made before the first sign-in) becomes this account's.
   */
  claim(owner) {
    const before = this.storage.getItem(OWNER_KEY);
    if (before === owner) return;
    if (before) {
      this.storage.setItem(`${STORE_KEY}@${before}`, JSON.stringify(this.get()));
      this.set(parseRecord(this.storage.getItem(`${STORE_KEY}@${owner}`)) ?? emptyRecord());
      this.storage.removeItem(`${STORE_KEY}@${owner}`);
    }
    this.storage.setItem(OWNER_KEY, owner);
  }
}
