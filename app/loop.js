// Plays one line of the song, round and round, in the singer's own voice.
const LEAD = 0.15; // seconds before the line, so its first sound is not clipped
const TAIL = 0.2;

export class LineLoop {
  /** `onState(playing)` and `onHeard(ms)` report to the page; `onError()` fires once both links have failed. */
  constructor(audio, { onState, onHeard, onError }) {
    Object.assign(this, { audio, onState, onHeard, onError, line: null, offset: 0, links: [], since: null });
    audio.preservesPitch = true;
    audio.addEventListener('timeupdate', () => this.wrap());
    audio.addEventListener('ended', () => { if (this.line) this.restart(); });
    audio.addEventListener('play', () => { this.since = performance.now(); this.onState(true); this.watch(); });
    audio.addEventListener('pause', () => { this.count(); this.onState(false); });
    audio.addEventListener('error', () => this.nextLink());
  }

  /** The links to try, best first. */
  load(links) {
    this.pause();
    this.line = null;
    this.links = links.filter(Boolean);
    this.nextLink();
  }

  nextLink() {
    const link = this.links.shift();
    if (!link) { this.onError(); return; }
    const resume = this.wanted;
    this.audio.src = link;
    if (resume) this.play();
  }

  get from() { return Math.max(0, this.line.start + this.offset - LEAD); }
  get to() { return this.line.end + this.offset + TAIL; }

  select(line) { this.count(); this.line = line; }
  restart() { this.audio.currentTime = this.from; return this.play(); }

  play() {
    this.wanted = true; this.lastLap = null;
    const { currentTime: t } = this.audio;
    if (this.line && (t < this.from - 0.05 || t >= this.to)) this.audio.currentTime = this.from;
    return this.audio.play().catch((e) => {
      if (e.name === 'NotAllowedError') this.pause(); // the browser wants a tap first; the button shows Play again
    });
  }

  pause() { this.wanted = false; this.lastLap = null; this.audio.pause(); }

  /** Once round, then `after` instead of the next round. Any other play or pause cancels it. */
  playOnce(after) { const p = this.restart(); this.lastLap = after; return p; }

  wrap() {
    if (!this.line || this.audio.paused || this.audio.currentTime < this.to) return;
    this.count();
    const after = this.lastLap;
    if (after) { this.pause(); after(); return; }
    this.audio.currentTime = this.from;
  }

  /** timeupdate comes about four times a second; a frame clock ends the loop on time while the page is visible. */
  watch() {
    if (this.audio.paused) return;
    this.wrap();
    requestAnimationFrame(() => this.watch());
  }

  count() {
    const now = performance.now();
    if (this.since !== null && this.line) this.onHeard(now - this.since);
    this.since = this.audio.paused ? null : now;
  }
}
