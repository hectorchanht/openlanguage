// Page language, set before the first paint. The header button calls setLang(); app.js re-renders on the change.
function setLang(l) {
  document.documentElement.lang = l === 'zh' ? 'zh-Hant' : 'en';
  try { localStorage.setItem('lang', l); } catch { /* private mode: the choice lasts for this page */ }
  document.querySelectorAll('.langbtn').forEach((b) => { b.textContent = l === 'zh' ? 'EN' : '繁中'; });
}
(() => {
  let saved = null;
  try { saved = localStorage.getItem('lang'); } catch { /* private mode */ }
  const lang = saved || ((navigator.language || '').toLowerCase().startsWith('zh') ? 'zh' : 'en');
  document.documentElement.lang = lang === 'zh' ? 'zh-Hant' : 'en';
  document.addEventListener('DOMContentLoaded', () => setLang(lang));
})();
