/* Dawn Game Analytics — shared fleet module (SINGLE SOURCE, do not fork per game).
 * Canonical source: github.com/hectorchanht/dawn-analytics browser/dawn-analytics.js
 * (inline THIS file byte-for-byte; `node scripts/check-inline.mjs <file>` proves a copy is current).
 * Standard: ~/workspace/dawn-game-analytics-standard.md (v1.2)
 * Design: hand-rolled PostHog capture-API client. No autocapture, no session
 * recording, no person profiles, no cookies. Anonymous UUID only.
 * Pseudonymous guardrails (Hector 2026-11-20 ruling, v1.2.0), pinned by
 * test/browser-guardrails.test.ts in the canonical repo:
 *   - the ID is a random UUID, never bound to an account: there is no
 *     identify, every event sets $process_person_profile:false, and caller
 *     props starting with '$' are dropped (no $set / $identify smuggling);
 *   - no IP stored: every event carries $ip:'0.0.0.0' + $geoip_disable:true,
 *     so PostHog ingestion never writes the request IP into the event;
 *   - resettable: DA.resetId() swaps in a fresh random ID (a new person);
 *   - opt-out (DA.setOptOut) and Do-Not-Track stop collection entirely.
 * Client error capture (v1.3.0, on by default, opt out per product with
 * DA.init({ errors: false })): uncaught errors and unhandled promise
 * rejections each become ONE `error` event — error_kind, message, source
 * file, line, col, page path. No stack; quoted text, e-mail addresses, long
 * numbers and URL queries are stripped from the message; paths carry no
 * query or fragment. At most errorLimit (5) per page load, the same error once. Pinned by
 * test/browser-errors.test.ts. Listeners are added, never assigned, so a
 * product's own window.onerror keeps working.
 * If PH_KEY is empty the module is a silent no-op (games must never break
 * because analytics is unconfigured or blocked).
 *
 * Options (v1.4.0, all optional; defaults in the frozen DA.DEFAULT_OPTIONS,
 * which this module itself reads): key, host, flushIntervalMs, batchSize,
 * errorLimit, errorMessageMaxLength, storagePrefix, plus game/type/version/
 * errors. The privacy guardrail ($ip / $geoip_disable /
 * $process_person_profile, no '$' caller props) is NOT an option.
 *
 * Usage per product (inline this file, then):
 *   DA.init({ game: 'nighthunt', version: 'nighthunt-v6-...' });
 *   DA.track('milestone', { milestone_id: 'first_kill' });
 * The `game` property is the fleet-wide PRODUCT SLUG carrier (historical name,
 * kept so games/apps/sites share one field — do not rename). Apps and sites
 * pass type: DA.init({ game: 'openmusic', type: 'app', version: '...' });
 * type is 'game' (default) | 'app' | 'site', emitted as `product_type`.
 * Settings opt-out toggle must call DA.setOptOut(true/false).
 */
(function () {
  'use strict';

  /* ===== DEFAULTS — a product overrides any of these per call: DA.init({ key, host, ... }) ===== */
  var PH_KEY = 'phc_Dn2EebGR8eVrLKfQwArtfwxE4cUKQq2NPhwMRph4LqUf'; // PostHog project API key (public client key, phc_...). Empty = inert. Filled 2026-11-30 (Default project 657661, US cloud).
  var PH_HOST = 'https://us.i.posthog.com'; // US cloud = us.i.posthog.com, EU cloud = eu.i.posthog.com.

  var DEFAULT_OPTIONS = Object.freeze({
    key: PH_KEY,               // PostHog public client key; '' = inert
    host: PH_HOST,             // ingest host; events POST to <host>/batch/
    game: '',                  // product slug (fleet-wide `game` property)
    type: 'game',              // 'game' | 'app' | 'site' -> product_type
    version: '',               // build tag -> game_version
    errors: true,              // client error capture
    flushIntervalMs: 5000,     // queue flush timer, ms
    batchSize: 10,             // queue length that flushes at once
    errorLimit: 5,             // error events per page load
    errorMessageMaxLength: 200, // error message chars kept after scrubbing
    storagePrefix: 'dawn'      // localStorage keys: <prefix>-anon-id, <prefix>-analytics-off, <prefix>-last-visit
  });
  /* ============================================================ */

  var state = {
    inited: false,
    enabled: false,
    game: '',
    type: 'game',
    version: '',
    sessionId: '',
    startedAt: 0,
    runStartedAt: 0,
    anonId: '',
    isReturning: false,
    queue: [],
    timer: null,
    errorsSent: 0,
    errorSeen: {},
    key: DEFAULT_OPTIONS.key,
    host: DEFAULT_OPTIONS.host,
    flushIntervalMs: DEFAULT_OPTIONS.flushIntervalMs,
    batchSize: DEFAULT_OPTIONS.batchSize,
    errorLimit: DEFAULT_OPTIONS.errorLimit,
    errorMessageMaxLength: DEFAULT_OPTIONS.errorMessageMaxLength,
    storagePrefix: DEFAULT_OPTIONS.storagePrefix
  };

  // localStorage keys, from the storage prefix.
  function lsAnon() { return state.storagePrefix + '-anon-id'; }
  function lsOff() { return state.storagePrefix + '-analytics-off'; }
  function lsLast() { return state.storagePrefix + '-last-visit'; }

  // A caller value of the right kind wins; anything else keeps the default
  // (a bad option must never break the product).
  function pickStr(v, d) { return typeof v === 'string' ? v : d; }
  function pickInt(v, d, min) {
    return typeof v === 'number' && isFinite(v) && v >= min ? Math.floor(v) : d;
  }

  function lsGet(k) { try { return window.localStorage.getItem(k); } catch (e) { return null; } }
  function lsSet(k, v) { try { window.localStorage.setItem(k, v); } catch (e) {} }
  function lsDel(k) { try { window.localStorage.removeItem(k); } catch (e) {} }

  function uuid() {
    if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function (c) {
      var r = (Math.random() * 16) | 0, v = c === 'x' ? r : (r & 0x3) | 0x8;
      return v.toString(16);
    });
  }

  function optedOut() {
    if (lsGet(lsOff()) === '1') return true;
    try { if (navigator.doNotTrack === '1' || window.doNotTrack === '1') return true; } catch (e) {}
    return false;
  }

  function platform() {
    var w = window.innerWidth || 0;
    if (w <= 640) return 'mobile';
    if (w <= 1024) return 'tablet';
    return 'desktop';
  }

  function bucket(sec) {
    if (sec < 60) return '<60';
    if (sec < 300) return '60-300';
    if (sec < 900) return '300-900';
    return '>900';
  }

  function baseProps() {
    return {
      game: state.game,
      product_type: state.type,
      game_version: state.version,
      lang: (document.documentElement && document.documentElement.lang) || '',
      session_id: state.sessionId,
      is_returning: state.isReturning,
      platform: platform(),
      $lib: 'dawn-analytics',
      $lib_version: '1.5.0',
      // Guardrails — see header. A non-empty $ip is kept by PostHog ingestion
      // instead of the request IP (null/'' would be overwritten).
      $ip: '0.0.0.0',
      $geoip_disable: true,
      $process_person_profile: false
    };
  }

  // Caller props may never set PostHog reserved ($-prefixed) keys: that is how
  // an IP, a person property or an identify could be smuggled in.
  function mergeProps(p, props) {
    if (props) for (var k in props) {
      if (Object.prototype.hasOwnProperty.call(props, k) && k.charAt(0) !== '$') p[k] = props[k];
    }
    return p;
  }

  function send(events) {
    if (!events.length) return;
    var payload = JSON.stringify({
      api_key: state.key,
      batch: events.map(function (e) {
        return {
          event: e.event,
          distinct_id: state.anonId,
          properties: e.properties,
          timestamp: e.timestamp
        };
      })
    });
    var url = state.host.replace(/\/+$/, '') + '/batch/';
    try {
      if (navigator.sendBeacon) {
        var blob = new Blob([payload], { type: 'application/json' });
        if (navigator.sendBeacon(url, blob)) return;
      }
    } catch (e) {}
    try {
      fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: payload, keepalive: true }).catch(function () {});
    } catch (e) {}
  }

  function flush() {
    if (!state.enabled || !state.queue.length) return;
    var evts = state.queue.slice();
    state.queue.length = 0;
    send(evts);
  }

  function track(event, props) {
    if (!state.inited) return;
    if (optedOut()) { state.enabled = false; return; }
    if (!state.enabled) return;
    var p = mergeProps(baseProps(), props);
    // v1.5.0: run_end needs duration_s (standard v1.2 §4, coarse bucket).
    // The module times runs so no call site has to: from the last run_start,
    // else from session start. A call site's own duration_s is kept.
    var now = Date.now();
    if (event === 'run_start') state.runStartedAt = now;
    if (event === 'run_end' && !('duration_s' in p)) {
      p.duration_s = bucket(Math.round((now - (state.runStartedAt || state.startedAt)) / 1000));
      state.runStartedAt = 0;
    }
    state.queue.push({ event: event, properties: p, timestamp: new Date().toISOString() });
    if (state.queue.length >= state.batchSize) flush();
  }

  // ---- client error capture (v1.3.0) ----
  // No PII: what a user typed reaches error messages through quoted
  // snippets (JSON.parse, validation), so every quoted run goes; so do
  // e-mail addresses, numbers of 5+ digits (amounts, ids) and URL queries.
  function scrub(msg) {
    return String(msg)
      .replace(/^Uncaught (\(in promise\) )?/, '')
      .replace(/"[^"]*"|'[^']*'|`[^`]*`/g, '"..."')
      .replace(/[^\s@"'`]+@[^\s@"'`]+\.[a-z]{2,}/gi, '[email]')
      .replace(/(https?:\/\/[^\s?#"'`]*)[?#][^\s"'`]*/gi, '$1')
      .replace(/\d{5,}/g, '#')
      .slice(0, state.errorMessageMaxLength);
  }

  // Same-origin file → its path; another origin → origin + path. Never a
  // query or fragment (tokens live there).
  function where(url) {
    if (!url) return '';
    try {
      var u = new URL(String(url), location.href);
      return u.origin === location.origin ? u.pathname : u.origin + u.pathname;
    } catch (e) { return ''; }
  }

  function describeReason(r) {
    if (r instanceof Error || (r && typeof r === 'object' && 'message' in r && 'name' in r)) {
      return (r.name ? r.name + ': ' : '') + r.message;
    }
    if (typeof r === 'string') return r;
    return 'non-error rejection';
  }

  function captureError(kind, message, source, line, col) {
    if (state.errorsSent >= state.errorLimit) return;
    var msg = scrub(message);
    var src = where(source);
    var key = kind + '|' + msg + '|' + src + '|' + line;
    if (state.errorSeen[key]) return;
    state.errorSeen[key] = 1;
    state.errorsSent++;
    track('error', {
      error_kind: kind,
      message: msg,
      source: src,
      line: typeof line === 'number' ? line : 0,
      col: typeof col === 'number' ? col : 0,
      page_path: location.pathname
    });
    flush(); // now: the page may be about to die
  }

  function onError(e) {
    try {
      // Script errors are ErrorEvents; a bare Event (a resource that failed
      // to load, a synthetic dispatch) is not a client JS error.
      if (!e || typeof e.message !== 'string' || !e.message && !e.error) return;
      var m = e.error ? describeReason(e.error) : e.message;
      captureError('error', m, e.filename, e.lineno, e.colno);
    } catch (x) {}
  }

  function onRejection(e) {
    try {
      var m;
      try { m = describeReason(e && e.reason); } catch (x) { m = 'unreadable rejection'; }
      captureError('rejection', m, '', 0, 0);
    } catch (x) {}
  }

  function init(opts) {
    if (state.inited) return;
    state.inited = true;
    opts = opts || {};
    var D = DEFAULT_OPTIONS;
    state.game = opts.game || D.game;
    state.type = opts.type || D.type;
    state.version = opts.version || D.version;
    state.key = pickStr(opts.key, D.key);
    state.host = pickStr(opts.host, '') || D.host;
    state.flushIntervalMs = pickInt(opts.flushIntervalMs, D.flushIntervalMs, 1);
    state.batchSize = pickInt(opts.batchSize, D.batchSize, 1);
    state.errorLimit = pickInt(opts.errorLimit, D.errorLimit, 0);
    state.errorMessageMaxLength = pickInt(opts.errorMessageMaxLength, D.errorMessageMaxLength, 1);
    state.storagePrefix = pickStr(opts.storagePrefix, '') || D.storagePrefix;
    if (!state.key) return; // inert until key is configured
    if (optedOut()) return;

    var prev = lsGet(lsAnon());
    state.isReturning = !!prev;
    state.anonId = prev || uuid();
    if (!prev) lsSet(lsAnon(), state.anonId);

    var last = parseInt(lsGet(lsLast()) || '0', 10);
    var now = Date.now();
    lsSet(lsLast(), String(now));

    state.sessionId = uuid();
    state.startedAt = now;
    state.enabled = true;

    track('session_start', {});
    if (state.isReturning && last) {
      var days = Math.floor((now - last) / 86400000);
      track('return_visit', { days_since_last: days });
    }

    state.timer = setInterval(flush, state.flushIntervalMs);

    if ((typeof opts.errors === 'boolean' ? opts.errors : D.errors) !== false) {
      window.addEventListener('error', onError);
      window.addEventListener('unhandledrejection', onRejection);
    }

    function endSession() {
      if (!state.enabled) return;
      var dur = Math.round((Date.now() - state.startedAt) / 1000);
      var p = baseProps();
      // v1.5.0: the standard (v1.2 §4) names this duration_s, sent as the
      // coarse bucket; v1.4.0 and earlier sent an undeclared duration_bucket.
      p.duration_s = bucket(dur);
      state.queue.push({ event: 'session_end', properties: p, timestamp: new Date().toISOString() });
      // v1.2.0: flush BEFORE disabling — v1.1.0 disabled first, so flush()
      // returned early and session_end (plus anything queued) was never sent.
      flush();
      state.enabled = false;
    }
    window.addEventListener('pagehide', endSession);
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'hidden') flush();
    });
  }

  function setOptOut(off) {
    if (off) {
      track('analytics_optout', {}); // last event before shutdown, if enabled
      flush();
      state.enabled = false;
      lsSet(lsOff(), '1');
      lsDel(lsAnon());
      if (state.timer) clearInterval(state.timer);
    } else {
      lsDel(lsOff());
      // Takes effect next session start (init already ran); flag for games to re-init on reload.
    }
  }

  // "Reset my anonymous ID": everything after this counts as a NEW person.
  // Pending events still go out under the old ID first; the old ID is then
  // never sent again (it was never linked to anything, so nothing to unlink).
  // Returns the new ID, or '' when collection is off.
  function resetId() {
    flush();
    if (!state.enabled) { lsDel(lsAnon()); return ''; }
    state.anonId = uuid();
    lsSet(lsAnon(), state.anonId);
    state.isReturning = false;
    state.sessionId = uuid();
    state.startedAt = Date.now();
    return state.anonId;
  }

  window.DA = {
    init: init,
    track: track,
    setOptOut: setOptOut,
    resetId: resetId,
    flush: flush,
    DEFAULT_OPTIONS: DEFAULT_OPTIONS,
    _state: state // exposed for probes/tests only
  };
})();
