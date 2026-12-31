// One real sign-in on the live sites, with a throwaway mailbox (guerrillamail.com): emailed code, learn a line by
// typing, saved on the server, signed in on OpenAcademy too, signed out. Nothing is stubbed; analytics is blocked,
// because a test is not a visit. Each run leaves one empty OpenMusic account and one learner row, so run it by hand
// after a change to sign-in or sync, not on a schedule. How to run: .tests/README.md
import { chromium } from 'playwright-core';
import { randomBytes } from 'node:crypto';
import assert from 'node:assert/strict';
const OUT = process.argv[2];
const OL = 'https://openlanguage.dawnstudio.app', OA = 'https://openacademy.dawnstudio.app';
const LINE = 'あの日描いた想い消せないまま';
const snap = (p, n) => OUT && p.screenshot({ path: `${OUT}/${n}.png` });
const log = (s) => console.log(`${new Date().toISOString().slice(11, 19)} ${s}`);
let sid = '';
const mail = async (q) => { const r = await (await fetch(`https://api.guerrillamail.com/ajax.php?${q}${sid ? `&sid_token=${sid}` : ''}`, { signal: AbortSignal.timeout(15000) })).json(); sid = r.sid_token ?? sid; return r; };
await mail('f=get_email_address');
const { email_addr: email } = await mail(`f=set_email_user&lang=en&email_user=dawn-e2e-${randomBytes(8).toString('hex')}`);
log('mailbox ready: ' + email);
const b = await chromium.launch({ channel: 'chrome', args: ['--mute-audio'] });
try {
  const ctx = await b.newContext({ viewport: { width: 320, height: 640 }, deviceScaleFactor: 2, locale: 'zh-HK' });
  await ctx.route('**/us.i.posthog.com/**', (r) => r.abort());
  const p = await ctx.newPage();
  p.on('response', (r) => /\/api\/(account|learner)/.test(r.url()) && log(`  ${r.request().method()} ${new URL(r.url()).pathname} ${r.status()}`));
  await p.goto(OL + '/learn'); await p.waitForSelector('#email');
  await p.fill('#email', email); await p.click('#account button[type=submit]');
  await p.waitForSelector('#code, #account [role=alert]', { timeout: 30000 });
  assert.ok(await p.locator('#code').count(), 'refused: ' + await p.textContent('#account'));
  log('code asked for');
  let code = null;
  for (let i = 0; i < 14 && !code; i++) {
    await new Promise((f) => setTimeout(f, 5000));
    for (const m of (await mail('f=get_email_list&offset=0')).list ?? []) {
      if (/guerrillamail/.test(m.mail_from)) continue;
      const full = await mail('f=fetch_email&email_id=' + m.mail_id);
      const text = `${m.mail_subject} ${String(full.mail_body).replace(/<style[\s\S]*?<\/style>/g, ' ').replace(/<[^>]+>/g, ' ')}`;
      code = text.match(/(?<![\w#=/-])\d{6}(?![\w-])/)?.[0] ?? null;
      log(`mail from ${m.mail_from}: ${code ? 'code found' : 'no code in it'}`);
    }
  }
  assert.ok(code, 'no code arrived');
  await p.fill('#code', code); await p.click('#account button[type=submit]');
  await p.waitForSelector('#account .pill-known', { timeout: 30000 });
  log('OpenLanguage: ' + (await p.textContent('#account')).slice(0, 120));
  await p.goto(`${OL}/learn?song=3396263335&t=${encodeURIComponent('ロストライン')}&a=x&line=${encodeURIComponent(LINE)}`);
  await p.waitForSelector('#typed', { state: 'attached', timeout: 30000 });
  for (let i = 0; i < 3; i++) {
    await p.evaluate(() => { for (const d of document.querySelectorAll('details')) d.open = true; });
    await p.fill('#typed', LINE); await p.press('#typed', 'Enter'); await p.waitForTimeout(700);
  }
  log('verdict: ' + await p.textContent('.verdict'));
  await snap(p, 's1-line');
  await p.waitForTimeout(4000);
  await p.goto(OL + '/learn'); await p.waitForSelector('#account .pill-known', { timeout: 30000 });
  await p.locator('#account').scrollIntoViewIfNeeded(); await snap(p, 's2-openlanguage');
  const got = await (await ctx.request.get(OL + '/api/learner')).json();
  log(`server record: rev ${got.rev}, items ${Object.keys(got.record.items).length}, reps ${Object.values(got.record.items).map((i) => i.card.reps)}`);
  await p.goto(OA + '/learn'); await p.waitForSelector('#account .pill-known', { timeout: 30000 });
  log('OpenAcademy: ' + (await p.textContent('#account')).slice(0, 120));
  assert.ok((await p.textContent('#account')).includes(email), 'OpenAcademy names another account');
  await p.locator('#account').scrollIntoViewIfNeeded(); await snap(p, 's3-openacademy');
  assert.ok(got.rev >= 1 && Object.keys(got.record.items).length >= 1, 'nothing stored');
  // end the session, so no signed-in cookie of the test outlives it
  await p.locator('#account button').last().click(); await p.waitForSelector('#email', { timeout: 30000 });
  log('signed out from OpenAcademy; OpenLanguage says ' + JSON.stringify(await (await ctx.request.get(OL + '/api/account')).json()));
  log('PASS');
} finally { await b.close(); }
