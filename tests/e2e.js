// End-to-end test against a THROWAWAY SnappyMail. Needs two mailboxes that have no 2FA yet,
// the two-factor-auth plugin with enforcement on, and multi-account-2fa enabled.
//   BASE_URL=http://localhost:8888/ MAIN_EMAIL=a@x.test MAIN_PASSWORD=... \
//   LINKED_EMAIL=b@y.test LINKED_PASSWORD=... node e2e.js          (npm i playwright-core)
const { chromium } = require('playwright-core');
const crypto = require('crypto');
const { execFileSync } = require('child_process');

const E = process.env;
const BASE = E.BASE_URL || 'http://localhost:8888/';
const MAIN = { email: E.MAIN_EMAIL, password: E.MAIN_PASSWORD };
const LINKED = { email: E.LINKED_EMAIL, password: E.LINKED_PASSWORD };
let failures = 0;
let lastPage; // screenshot of it on errors, if SHOT is set
const check = (name, ok, extra = '') => { if (!ok) failures++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : '  ' + extra}`); };

function totp(secret, offset) {
  const abc = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = '';
  for (const c of secret) bits += abc.indexOf(c).toString(2).padStart(5, '0');
  const key = Buffer.from(bits.match(/.{8}/g).map((b) => parseInt(b, 2)));
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000) + offset));
  const h = crypto.createHmac('sha1', key).update(msg).digest(), o = h[19] & 15;
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1e6).padStart(6, '0');
}
const used = new Set();
// A code the server has not seen yet (it refuses replays); waits for the next window if needed.
async function code(account) {
  for (;;) {
    for (const offset of [0, 1, -1]) {
      const c = totp(account.secret, offset);
      if (!used.has(account.email + c)) { used.add(account.email + c); return c; }
    }
    await new Promise((r) => setTimeout(r, 3000));
  }
}
const wrongCode = (account) => ['000000', '111111', '222222', '333333'].find((c) => ![-1, 0, 1].some((o) => totp(account.secret, o) === c));

async function closeDialogs(page) {
  await page.waitForTimeout(1500);
  const identity = page.locator('#rl-popups dialog[open]:not(.linked-2fa)');
  if (await identity.count()) {
    const name = identity.first().locator('input:visible').first();
    if (await name.count()) await name.fill('Test').catch(() => {});
    await identity.first().locator('button:has-text("Save")').first().click({ timeout: 3000 }).catch(() => {});
    await page.waitForTimeout(800);
    await page.keyboard.press('Escape');
  }
}
async function open(browser) {
  const context = await browser.newContext({ locale: 'en-US' });
  const page = await context.newPage();
  lastPage = page;
  page.on('dialog', (d) => { page.lastAlert = d.message(); d.accept(); });
  await page.goto(BASE);
  await page.waitForSelector('input[name=Email]');
  return { context, page };
}
async function login(page, account, totpCode) {
  await page.fill('input[name=Email]', account.email);
  await page.fill('input[name=Password]', account.password);
  await page.fill('input[name=totp_code]', totpCode);
  await page.click('.buttonLogin');
  await page.waitForSelector('#top-system-dropdown-id', { timeout: 30000 });
}
const request = (page, action, params) => page.evaluate(([a, p]) => new Promise((resolve) =>
  rl.pluginRemoteRequest((iError, data) => resolve({ ok: !iError && !!data?.Result, result: data?.Result, text: data?.messageAdditional || '' }), a, p)), [action, params]);

// Calls a core SnappyMail action the way a hand-made request would (pluginRemoteRequest cannot:
// it prefixes "Plugin"). `verb` is the HTTP method.
const core = (page, action, params, verb = 'POST') => page.evaluate(async ([a, p, v]) => {
  const res = await fetch('?/Json/&q[]=/0/', { method: v, headers: { 'Content-Type': 'application/json', 'X-SM-Token': rl.settings.get('System').token },
    body: JSON.stringify({ Action: a, ...p }) });
  const raw = await res.text();
  let data = {};
  try { data = JSON.parse(raw); } catch (e) { /* not JSON */ }
  return { ok: !!data.Result, code: data.ErrorCode, text: data.messageAdditional || data.message || raw.slice(0, 80) };
}, [action, params, verb]);

async function enrol(browser, account) {
  const { context, page } = await open(browser);
  await login(page, account, '');
  const created = await request(page, 'CreateTwoFactorSecret', {});
  account.secret = created.result?.Secret;
  const enabled = await request(page, 'EnableTwoFactor', { Enable: '1' });
  check(`${account.email}: own 2FA set up`, !!account.secret && enabled.ok);
  await context.close();
}
async function mainSession(browser) {
  const s = await open(browser);
  await login(s.page, MAIN, await code(MAIN));
  await closeDialogs(s.page);
  return s;
}
const activeAccount = (page) => page.locator('#top-system-dropdown-id .accountPlace').first().getAttribute('title');
async function menu(page, text) {
  lastPage = page;
  await page.locator('#top-system-dropdown-id:visible').first().click();
  await page.locator('menu.dropdown-menu a:visible', { hasText: text }).first().click();
}
async function addLinked(page, password, totpCode) {
  const popup = page.locator('#V-PopupsAccount');
  if (!(await popup.locator('input[name=email]').isVisible().catch(() => false))) await menu(page, 'Add Account');
  await popup.locator('input[name=email]').fill(LINKED.email);
  await popup.locator('input[name=password]').fill(password);
  await popup.locator('input[name=totp_code]').fill(totpCode);
  const answer = page.waitForResponse((r) => r.url().includes('/?/Json/') && (r.request().postData() || '').includes('AccountSetup'));
  await popup.locator('.buttonAddAccount').click();
  const body = await (await answer).json();
  await page.waitForTimeout(1500);
  const alert = popup.locator('.alert');
  const shown = (await alert.isVisible().catch(() => false)) ? (await alert.innerText()).replace(/\s+/g, ' ') : '';
  return { ok: !!body.Result, text: body.messageAdditional || '', shown };
}
// Domain of the linked account sends through PHP mail() (SNAPPYMAIL_CONTAINER: the docker container
// of the throwaway webmail, to edit its domain file). Without it those checks are skipped.
function setPhpMail(on) {
  const file = `/var/lib/snappymail/_data_/_default_/domains/${LINKED.email.split('@')[1]}.json`;
  execFileSync('docker', ['exec', E.SNAPPYMAIL_CONTAINER, 'php', '-r',
    '$f=$argv[1]; $d=json_decode(file_get_contents($f),true); if ($argv[2]) { $d["SMTP"]["usePhpMail"]=true; } else { unset($d["SMTP"]["usePhpMail"]); } file_put_contents($f, json_encode($d, JSON_PRETTY_PRINT));',
    file, on ? '1' : ''], { stdio: 'pipe' });
}
const sendMail = (page, from) => core(page, 'SendMessage', { from, to: MAIN.email, subject: 'multi-account-2fa test', plain: 'test' });
// The linked account is the one in use, the browser is no longer trusted (no cookie), mail() is the transport.
async function phpMailChecks(context, page, email, trustCookies) {
  if (!E.SNAPPYMAIL_CONTAINER) { console.log('SKIP  PHP mail checks (set SNAPPYMAIL_CONTAINER)'); return; }
  check('PHP mail checks start on the linked account', await activeAccount(page) === email, await activeAccount(page));
  setPhpMail(true);
  try {
    let a = await sendMail(page, email);
    console.log(`      trusted send: ok=${a.ok} code=${a.code} ${a.text}`);
    check('control: PHP mail send is not refused by the guard in a remembered browser', !/AuthError|linked-2fa/.test(a.text), a.text);
    for (const c of trustCookies) await context.clearCookies({ name: c.name });
    a = await sendMail(page, email);
    console.log(`      untrusted send: ok=${a.ok} code=${a.code} ${a.text}`);
    check('PHP mail send is refused when the browser is no longer trusted', !a.ok && /AuthError|linked-2fa/.test(a.text), a.text);
    await context.addCookies(trustCookies);
  } finally { setPhpMail(false); }
}
async function switchTo(page, email) {
  await menu(page, email.split('@')[1]);
  await page.waitForTimeout(3500);
  await closeDialogs(page); // first visit to an account asks for its display name
}

(async () => {
  const browser = await chromium.launch({ channel: E.BROWSER_CHANNEL || 'msedge', headless: true });

  await enrol(browser, MAIN);
  const first = await mainSession(browser);

  let r = await addLinked(first.page, LINKED.password, '');
  check('cannot link an account that has no 2FA yet', !r.ok && r.text.includes('linked-2fa:not-enrolled'), r.text);
  check('the add form says so in plain words, without the code', r.shown.includes(`Sign in to ${LINKED.email} directly`) && !r.shown.includes('linked-2fa'), r.shown);
  await enrol(browser, LINKED);

  r = await addLinked(first.page, LINKED.password, '');
  check('adding without the code is refused', !r.ok && r.text.includes('linked-2fa:required'), r.text);
  check('the add form asks for a valid code, without the marker', r.shown.includes('Wrong code.') && !r.shown.includes('linked-2fa'), r.shown);
  r = await addLinked(first.page, LINKED.password, wrongCode(LINKED));
  check('adding with a wrong code is refused', !r.ok && r.text.includes('linked-2fa:invalid'), r.text);
  check('the add form shows the translated message for a wrong code', r.shown.includes('Wrong code.') && !r.shown.includes('linked-2fa') && !r.shown.includes(' - '), r.shown);
  r = await addLinked(first.page, LINKED.password + 'x', wrongCode(LINKED));
  check('wrong password says nothing about the code', !r.ok && !r.text.includes('linked-2fa'), r.text);
  check('the add form shows no code message for a wrong password', !r.shown.includes('linked-2fa') && !r.shown.includes('Wrong code'), r.shown);
  r = await addLinked(first.page, LINKED.password, await code(LINKED));
  check('adding with the right code works', r.ok, r.text);

  await switchTo(first.page, LINKED.email);
  check('same browser switches without asking', await first.page.locator('dialog.linked-2fa').count() === 0
    && await activeAccount(first.page) === LINKED.email, await activeAccount(first.page));
  await switchTo(first.page, MAIN.email);
  check('switches back to the main account', await activeAccount(first.page) === MAIN.email);
  await first.context.close();

  // A second browser: knows the main password and code, not yet the linked code.
  const second = await mainSession(browser);
  const email = LINKED.email;
  // A new sign-in of the main account starts with nothing linked, even though the first
  // browser still has the account open.
  let a = await core(second.page, 'AccountSwitch', { Email: email });
  check('a new sign-in does not inherit linked accounts', !a.ok && !a.text.includes('linked-2fa'), a.text);
  r = await addLinked(second.page, LINKED.password, await code(LINKED));
  check('linking in the second browser works with the code', r.ok, r.text);
  // Forget this browser, so the linked account is listed but its code is needed again.
  for (const c of (await second.context.cookies()).filter((c) => c.name.startsWith('sm2fa_'))) {
    await second.context.clearCookies({ name: c.name });
  }
  await second.page.reload(); await closeDialogs(second.page);
  a = await core(second.page, 'AccountSwitch', { Email: email });
  check('API switch without code is refused', !a.ok && a.text.includes('linked-2fa'), a.text);
  a = await core(second.page, 'AccountUnread', { email });
  check('API unread counter is refused', !a.ok && a.text.includes('linked-2fa'), a.text);
  a = await core(second.page, 'AccountImport', { email });
  check('API mail import is refused', !a.ok && a.text.includes('linked-2fa'), a.text);
  // SnappyMail builds the method name from verb + action ("D" + "oAccountSwitch"), which would
  // slip past action hooks. Either the web server rejects the verb (the official image answers
  // 405) or the login guard has to refuse.
  a = await core(second.page, 'oAccountSwitch', { Email: email }, 'D');
  check('verb/action trick does not get through', !a.ok && /405 Not Allowed|linked-2fa/.test(a.text), a.text);
  await second.page.reload(); await closeDialogs(second.page);
  check('still on the main account after those attempts', await activeAccount(second.page) === MAIN.email);

  await switchTo(second.page, email);
  const dialog = second.page.locator('dialog.linked-2fa');
  check('menu switch asks for the code', await dialog.count() === 1);
  // Playwright treats a transparent element as visible, so check what a person would see.
  const seen = await dialog.evaluate((d) => {
    const style = getComputedStyle(d), box = d.getBoundingClientRect();
    return style.opacity === '1' && style.backgroundColor !== 'rgba(0, 0, 0, 0)' && box.top >= 0 && box.height > 100;
  });
  check('the code dialog is really visible', seen);
  await dialog.locator('.cancel').click();
  check('cancel stays on the main account', await activeAccount(second.page) === MAIN.email);
  await switchTo(second.page, email);
  await dialog.locator('input[name=code]').fill(wrongCode(LINKED));
  await dialog.locator('[type=submit]').click();
  await second.page.waitForTimeout(7000);
  check('wrong code keeps the dialog open', await dialog.count() === 1);
  check('wrong code shows an error message', await dialog.locator('.error').isVisible());
  const dialogText = (await dialog.locator('.error').innerText()).trim();
  check('the dialog message is the translated text, without the marker', dialogText === 'Wrong code.', dialogText);
  await dialog.locator('input[name=code]').fill(await code(LINKED));
  await dialog.locator('[type=submit]').click();
  await second.page.waitForTimeout(5000);
  check('right code opens the linked account', await activeAccount(second.page) === email, await activeAccount(second.page));
  const trust = (await second.context.cookies()).find((c) => c.name.startsWith('sm2fa_'));
  const days = trust ? (trust.expires - Date.now() / 1000) / 86400 : 0;
  check('browser remembered with an HttpOnly cookie', !!trust && trust.httpOnly && days > 28, `days=${days}`);
  await switchTo(second.page, MAIN.email);
  await switchTo(second.page, email);
  check('no second prompt in that browser', await dialog.count() === 0 && await activeAccount(second.page) === email);
  const kept = (await second.context.cookies()).filter((c) => c.name.startsWith('sm2fa_'));
  await phpMailChecks(second.context, second.page, email, kept);
  await switchTo(second.page, MAIN.email);

  // Positive controls: the same hand-made calls work in a remembered browser, so the refusals mean something.
  a = await core(second.page, 'AccountUnread', { email });
  check('control: unread counter works once remembered', a.ok, a.text);
  a = await core(second.page, 'AccountSwitch', { Email: email });
  check('control: the same switch call works once remembered', a.ok, a.text);
  // The page's CSRF token belongs to the account it was loaded with: reload and go back.
  await second.page.reload(); await closeDialogs(second.page);
  await switchTo(second.page, MAIN.email);
  check('back on the main account after the controls', await activeAccount(second.page) === MAIN.email);

  // Signing out leaves only the account in use.
  await switchTo(second.page, email);
  check('sign-out test starts on the linked account', await activeAccount(second.page) === email);
  await menu(second.page, 'Logout');
  await second.page.waitForSelector('#top-system-dropdown-id', { timeout: 30000 });
  await closeDialogs(second.page);
  check('signing out of a linked account keeps the main one signed in', await activeAccount(second.page) === MAIN.email, await activeAccount(second.page));
  a = await core(second.page, 'AccountSwitch', { Email: email });
  check('the account that signed out is no longer linked', !a.ok && !a.text.includes('linked-2fa'), a.text);
  r = await addLinked(second.page, LINKED.password, '');
  check('linking it again works, this browser is still remembered', r.ok, r.text);

  // Tampering with the cookie.
  await second.context.addCookies([{ ...trust, value: trust.value.slice(0, -2) + (trust.value.endsWith('00') ? '11' : '00') }]);
  a = await core(second.page, 'AccountSwitch', { Email: email });
  check('a tampered cookie is refused', !a.ok && a.text.includes('linked-2fa'), a.text);

  // The linked account keeps its own login requirement.
  const direct = await open(browser);
  await direct.page.fill('input[name=Email]', LINKED.email);
  await direct.page.fill('input[name=Password]', LINKED.password);
  await direct.page.click('.buttonLogin');
  await direct.page.waitForTimeout(8000);
  check('direct login to the linked account still needs its code', await direct.page.locator('input[name=Password]').isVisible());
  await direct.context.close();

  // Lock after repeated wrong codes.
  let last;
  for (let i = 0; i < 6; i++) last = await request(second.page, 'LinkedTwoFactorVerify', { email, totp_code: wrongCode(LINKED) });
  check('linking locks after repeated wrong codes', last.text.includes('linked-2fa:locked'), last.text);
  a = await request(second.page, 'LinkedTwoFactorVerify', { email, totp_code: await code(LINKED) });
  check('even the right code waits out the lock', !a.ok && a.text.includes('linked-2fa:locked'), a.text);
  a = await request(second.page, 'LinkedTwoFactorStatus', { email: 'nobody@' + email.split('@')[1] });
  check('cannot probe accounts that are not linked', !a.ok);

  // A new secret on the linked account revokes remembered browsers.
  const third = await open(browser);
  await login(third.page, LINKED, await code(LINKED));
  await closeDialogs(third.page);
  await request(third.page, 'CreateTwoFactorSecret', { Code: await code(LINKED) });
  const renewed = await request(third.page, 'ShowTwoFactorSecret', { Code: await code(LINKED) });
  const fresh = await request(third.page, 'EnableTwoFactor', { Enable: '1' });
  await third.context.close();
  await second.context.addCookies([trust]);
  a = await core(second.page, 'AccountSwitch', { Email: email });
  check('a new secret revokes the remembered browser', fresh.ok && !a.ok && a.text.includes('linked-2fa'), `${renewed.ok} ${a.text}`);

  // Signing out of the main account ends the session: nothing is linked on the next sign-in.
  a = await core(second.page, 'AccountSwitch', { Email: email });
  check('control: the linked account is still listed before signing out', !a.ok && a.text.includes('linked-2fa'), a.text);
  await second.page.reload(); await closeDialogs(second.page);
  await switchTo(second.page, MAIN.email);
  await menu(second.page, 'Logout');
  await second.page.waitForSelector('input[name=Email]', { timeout: 30000 });
  await login(second.page, MAIN, await code(MAIN));
  await closeDialogs(second.page);
  a = await core(second.page, 'AccountSwitch', { Email: email });
  check('after signing in again no account is linked', !a.ok && !a.text.includes('linked-2fa'), a.text);

  await browser.close().catch(() => {});
  console.log(failures ? `${failures} FAILED` : 'all passed');
  process.exit(failures ? 1 : 0);
})().catch(async (e) => { if (E.SHOT) await lastPage?.screenshot({ path: E.SHOT }).catch(() => {}); console.log('ERROR', e.message.split('\n').slice(0, 3).join(' | ')); process.exit(2); });
