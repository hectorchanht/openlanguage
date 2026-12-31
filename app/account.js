// The sign-in panel of the Dawn account: one panel for both doors, OpenLanguage and OpenAcademy.
import { busy, h, icon, put, skeleton } from './dom.js';

export const ACCOUNT_STR = {
  en: {
    accountTitle: 'Keep your progress on every device', accountNote: 'Sign in with your Dawn account, the same one as OpenMusic. No password: OpenMusic emails you a 6-digit code. A new email opens a new account.',
    email: 'Email', sendCode: 'Email me a code', code: '6-digit code', codeSent: (e) => `OpenMusic sent a code to ${e}. It works for 15 minutes.`, signIn: 'Sign in', otherEmail: 'Use another email',
    badEmail: 'That does not look like an email address.', badCode: 'That code is wrong or has expired. Check the newest email, or ask for a new code.', tooMany: 'Too many tries. Wait 10 minutes and try again.', accountFail: 'The account service did not answer. Try again in a moment.',
    signedInAs: 'Signed in as', syncBusy: 'Saving', syncOk: 'Saved to your account', syncFailed: 'Not saved yet', syncNow: 'Save now', signOut: 'Sign out',
    signOutFail: 'Your newest progress is not saved yet, so you are still signed in. Try again, or sign out all the same: this browser keeps it for your next sign-in here.', signOutAnyway: 'Sign out all the same', signedOutNote: 'Signing out clears what you learned from this browser. Your account keeps it.', retry: 'Try again',
  },
  zh: {
    accountTitle: '在每部裝置延續進度', accountNote: '以 Dawn 帳戶登入，與 OpenMusic 同一帳戶。毋須密碼：OpenMusic 會以電郵寄出 6 位數字登入碼。新電郵會開立新帳戶。',
    email: '電郵', sendCode: '寄出登入碼', code: '6 位數字登入碼', codeSent: (e) => `OpenMusic 已將登入碼寄往 ${e}，15 分鐘內有效。`, signIn: '登入', otherEmail: '改用其他電郵',
    badEmail: '電郵格式不正確。', badCode: '登入碼不正確或已過期。請查看最新一封電郵，或重新索取。', tooMany: '嘗試次數過多，請於 10 分鐘後再試。', accountFail: '帳戶服務沒有回應，請稍後再試。',
    signedInAs: '已登入', syncBusy: '儲存中', syncOk: '已存至帳戶', syncFailed: '尚未儲存', syncNow: '立即儲存', signOut: '登出',
    signOutFail: '最新進度尚未儲存，故仍保持登入。可重試，或照樣登出：此瀏覽器會代為保留，待你下次在此登入。', signOutAnyway: '照樣登出', signedOutNote: '登出後，此瀏覽器不再顯示已學內容；帳戶內仍有保存。', retry: '重試',
  },
};
const FAIL = { 400: 'badEmail', 401: 'badCode', 429: 'tooMany' };
const STATE = { busy: ['learning', 'syncBusy', 'dots'], ok: ['known', 'syncOk', 'check'], failed: ['failed', 'syncFailed', 'clock'] };

export class AccountPanel {
  /** Draws into `box`. `sync` = a LearnerSync, or null when storage is blocked: then there is nothing to keep. */
  constructor(box, { sync, lang, onSignedIn = () => {} }) {
    Object.assign(this, { box, sync, lang, onSignedIn, email: '', sent: false, error: null, working: false });
  }

  t(k, ...a) { const s = ACCOUNT_STR[this.lang()][k]; return typeof s === 'function' ? s(...a) : s; }

  /** One step behind its button. The panel is not redrawn until it ends, so the button keeps its lock and spinner. */
  async step(button, job) {
    this.working = true; this.error = null;
    await busy(button, async () => {
      try { await job(); } catch (e) { this.error = e.message === 'not-saved' ? 'signOutFail' : FAIL[e.status] ?? 'accountFail'; }
    });
    this.working = false;
    this.draw();
    this.box.querySelector('input')?.focus();
  }

  button(label, job, cls = 'btn') { return h('button', { class: cls, type: 'button', onclick: (e) => this.step(e.currentTarget, job) }, this.t(label)); }

  draw() {
    const { sync, box } = this;
    if (this.working) return;
    if (!sync) { put(box); return; }
    const title = h('h2', {}, this.t('accountTitle')), error = this.error ? h('p', { class: 'notice', role: 'alert' }, this.t(this.error)) : null;
    if (!sync.ready) put(box, title, skeleton(1, 'skeleton-row'));
    else if (sync.user) put(box, title, this.signedIn(error));
    else if (sync.state === 'failed') put(box, title, h('p', { class: 'muted', role: 'status' }, this.t('accountFail')), h('div', { class: 'account-line' }, this.button('retry', () => sync.start())));
    else put(box, title, this.form(error));
  }

  signedIn(error) {
    const { sync } = this, [cls, word, ic] = STATE[sync.state] ?? STATE.busy;
    const out = async (how) => { await sync.signOut(how); Object.assign(this, { sent: false, email: '' }); };
    return [
      h('div', { class: 'account-line' }, h('p', {}, `${this.t('signedInAs')} `, h('strong', {}, sync.user.email)), h('span', { class: `pill pill-${cls}`, role: 'status' }, icon(ic), this.t(word))), error,
      h('div', { class: 'account-line' }, sync.state === 'failed' ? this.button('syncNow', () => sync.sync()) : null,
        this.error === 'signOutFail' ? this.button('signOutAnyway', () => out({ unsaved: true })) : this.button('signOut', () => out())),
      h('p', { class: 'fine' }, this.t('signedOutNote'))];
  }

  form(error) {
    const { sync, sent } = this;
    const field = sent
      ? h('input', { id: 'code', type: 'text', inputmode: 'numeric', autocomplete: 'one-time-code', pattern: '[0-9]{6}', maxlength: 6, required: true })
      : h('input', { id: 'email', type: 'email', autocomplete: 'email', maxlength: 254, required: true, value: this.email, oninput: () => { this.email = field.value; } });
    const button = h('button', { class: 'btn', type: 'submit' }, this.t(sent ? 'signIn' : 'sendCode'));
    const send = sent
      ? async () => { await sync.signIn(this.email, field.value.trim()); this.sent = false; this.onSignedIn(); }
      : async () => { this.email = field.value.trim(); await sync.requestCode(this.email); this.sent = true; };
    return [
      h('p', { class: 'muted' }, sent ? this.t('codeSent', this.email) : this.t('accountNote')), error,
      h('form', { class: 'typed', onsubmit: (e) => { e.preventDefault(); if (!this.working) this.step(button, send); } },
        h('label', { for: field.id }, this.t(field.id)), h('div', { class: 'search-line' }, field, button)),
      sent ? h('button', { class: 'link', type: 'button', onclick: () => { Object.assign(this, { sent: false, error: null }); this.draw(); } }, this.t('otherEmail')) : null];
  }
}
