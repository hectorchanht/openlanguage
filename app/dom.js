// DOM helpers, text only: lyrics and titles are other people's words. Shared with OpenAcademy.
export function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'value') el.value = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  return put(el, kids);
}
/** Replaces what `el` holds; empty slots (null, false) draw nothing. */
export function put(el, ...kids) {
  el.replaceChildren(...kids.flat(Infinity).filter((x) => x != null && x !== false));
  return el;
}
const ICONS = {
  play: 'M8 5.5v13l10.5-6.5z', pause: 'M8.5 5.5v13M15.5 5.5v13', prev: 'M14.5 6 8.5 12l6 6', next: 'M9.5 6l6 6-6 6',
  mic: 'M12 3.5a3 3 0 0 1 3 3v5a3 3 0 0 1-6 0v-5a3 3 0 0 1 3-3zM5.5 11a6.5 6.5 0 0 0 13 0M12 17.5v3', stop: 'M7 7h10v10H7z',
  check: 'M5 12.5l4.5 4.5L19 7.5', clock: 'M12 7.5V12l3 2M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16z', dots: 'M6 12h.01M12 12h.01M18 12h.01', ring: 'M12 6a6 6 0 1 0 0 12 6 6 0 0 0 0-12z',
};
export function icon(name) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('aria-hidden', 'true'); svg.setAttribute('class', 'icon');
  const p = document.createElementNS(svg.namespaceURI, 'path');
  p.setAttribute('d', ICONS[name]); svg.append(p);
  return svg;
}
export const skeleton = (n, cls) => h('div', { class: 'skeletons', 'aria-hidden': 'true' }, Array.from({ length: n }, () => h('div', { class: `skeleton ${cls}` })));

/** Runs `job` with the button locked and a spinner in place of its icon, until the reply is back. */
export async function busy(button, job) {
  if (button.disabled) return;
  button.disabled = true; button.classList.add('busy'); button.setAttribute('aria-busy', 'true');
  try { await job(); } finally { button.disabled = false; button.classList.remove('busy'); button.removeAttribute('aria-busy'); }
}
