# Changelog

## 1.3.1 — 2026-12-11

- **PHP mail() path guarded.** A domain that sends through PHP `mail()` never reaches the SMTP login, so the check also runs on `smtp.before-connect` when `usePhpMail` is on. The stock send actions already log in to IMAP first and were refused there; this keeps the rule if a request reaches the SMTP step without that login.
- **Add-account form shows translated text.** The server answers with the reason code only (`linked-2fa:<reason>`) and the form maps it to the plugin's translation (account without 2FA, wrong or missing code, lock), so neither the code nor English-only text reaches the user. The code dialog uses the same mapping.
- Tests: checks for both added to `tests/e2e.js` (the PHP mail checks need `SNAPPYMAIL_CONTAINER`).

## 1.3.0 — 2026-12-11

- **Logout is per account.** Signing out of a linked account signs out of it alone and keeps the others open; signing out of the main account ends the session as before.
- Linked accounts no longer come back by themselves: each sign-in of the main account starts with none, and signing out clears them.
- Tests: sign-out scenarios added to `tests/e2e.js`.

## 1.2.0 — 2026-12-11

- Translations for every language SnappyMail ships (38). `node tests/langs.js` checks they stay complete.

## 1.1.0 — 2026-12-11

- **Renamed** the plugin folder from `linked-account-2fa` to `multi-account-2fa`. To upgrade: copy the new folder, update `enabled_list`, then delete the old folder. Remembered browsers stay valid. Settings saved in `plugin-linked-account-2fa.json` move to `plugin-multi-account-2fa.json`.
- Fixed: the code dialog was transparent, so a new browser only showed a dimmed screen. Update from 1.0.0.
- Fixed: 2FA data in older formats, and addresses typed with capitals, were reported as "no 2FA".
- Declares the dependency on Two Factor Authentication, requires SnappyMail 3.3.1, translations in JSON.

## 1.0.0 — 2026-12-10

- First release: linked accounts require their own TOTP code, remembered per browser.
- Guard on IMAP, SMTP and Sieve logins; attempt lock; replay protection; English and pt-BR.
