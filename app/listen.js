// The microphone side of the Dictation Gate: the browser's own speech recogniser writes down what it hears.
const Recogniser = globalThis.SpeechRecognition ?? globalThis.webkitSpeechRecognition;
export const canListen = Boolean(Recogniser);

/** One utterance → every transcript the recogniser offers. Rejects with a short reason the page can explain. */
export function listen(tag) {
  const rec = new Recogniser();
  Object.assign(rec, { lang: tag, interimResults: false, maxAlternatives: 5, continuous: false });
  const heard = new Promise((resolve, reject) => {
    rec.onresult = (e) => resolve([...e.results[0]].map((a) => a.transcript));
    rec.onerror = (e) => reject(new Error(e.error));
    rec.onend = () => reject(new Error('no-speech')); // no effect once a result has arrived
  });
  rec.start();
  return { heard, stop: () => rec.stop(), abort: () => rec.abort() };
}
