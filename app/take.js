// The learner's own voice for one line, to hear next to the singer's. It stays in this page: never sent, never saved.
export const canRecord = Boolean(globalThis.MediaRecorder && navigator.mediaDevices?.getUserMedia);
const MAX_MS = 20_000;

/** Starts recording. `done` resolves with an object URL; it rejects with the browser's error name. */
export function record() {
  let rec = null, cancelled = false, timer;
  const done = (async () => {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true }), close = () => stream.getTracks().forEach((t) => t.stop());
    if (cancelled) { close(); throw Object.assign(new Error('cancelled'), { name: 'AbortError' }); }
    try {
      const parts = [];
      rec = new MediaRecorder(stream);
      rec.ondataavailable = (e) => parts.push(e.data);
      const stopped = new Promise((resolve, reject) => { rec.onstop = resolve; rec.onerror = () => reject(new Error('recording')); });
      rec.start();
      timer = setTimeout(() => rec.state === 'recording' && rec.stop(), MAX_MS);
      await stopped;
      if (cancelled) throw Object.assign(new Error('cancelled'), { name: 'AbortError' });
      return URL.createObjectURL(new Blob(parts, { type: rec.mimeType }));
    } finally { clearTimeout(timer); close(); }
  })();
  const stop = () => { if (rec?.state === 'recording') rec.stop(); else cancelled = !rec; };
  return { done, stop, abort: () => { cancelled = true; if (rec?.state === 'recording') rec.stop(); } };
}
