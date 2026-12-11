# SnappyMail Multi-Account 2FA

**Keep several mailboxes open in [SnappyMail](https://github.com/the-djmaze/snappymail) and switch between them with one click, while each one keeps its own two-factor code.**

SnappyMail already lets one session hold several accounts ("Add account"), and it has an official two-factor plugin. The two do not combine: the code is only asked for the account you sign in with. A linked account opens without its own code, so the main account's second factor becomes the key to all of them.

This plugin closes that gap. The mailboxes stay independent: each has its own password and its own TOTP secret, so each can be moved, backed up or revoked on its own.

| | SnappyMail alone | With this plugin |
|---|---|---|
| Several accounts in one session | yes | yes |
| Linked account asks its own code | no | yes, once per browser |
| Switching afterwards | one click | one click |

![Asking for the code of a linked account](docs/code-dialog.png)

## What it does

- **Adding an account** needs its password **and** its current code.
- An account without 2FA cannot be linked (configurable). Sign in to it directly once and set it up.
- **On a new browser**, the first switch to a linked account asks for that account's code.
- **Remember on this browser** lasts 30 days and is renewed on use. Unticked, it lasts for the browser session (one day at most).
- **A new 2FA secret** on the linked account revokes every remembered browser.
- **Wrong codes** lock linking for that account (5 attempts, 10 minutes) and are written to SnappyMail's auth log like failed logins, so fail2ban rules apply.
- Interface texts in English and Brazilian Portuguese.
- Reads 2FA data saved by older versions of the Two Factor Authentication plugin.

## Requirements and compatibility

- SnappyMail 3.3.1 or newer, with additional accounts enabled.
- The official **[Two Factor Authentication](https://github.com/the-djmaze/snappymail/tree/master/plugins/two-factor-auth)** plugin (`two-factor-auth`). This plugin does not replace it: it reads the secrets that plugin stores and extends the protection to linked accounts.
- Server and phone clocks in sync (TOTP).

| Tested with | Version |
|---|---|
| SnappyMail (official Docker image) | 3.3.1 |
| two-factor-auth | 2.20.0 |

Other versions may work; run the [test](#testing) before relying on them.

## Installation

The plugin folder must be named `multi-account-2fa`.

### 1. Copy the folder

```bash
git clone https://github.com/heberholanda/snappymail-multi-account-2fa.git
cp -r snappymail-multi-account-2fa/multi-account-2fa <data>/_data_/_default_/plugins/
chown -R www-data:www-data <data>/_data_/_default_/plugins/multi-account-2fa
```

With the Docker image:

```bash
docker cp snappymail-multi-account-2fa/multi-account-2fa <container>:/var/lib/snappymail/_data_/_default_/plugins/
docker exec <container> chown -R www-data:www-data /var/lib/snappymail/_data_/_default_/plugins
```

### 2. Enable it

Install **Two Factor Authentication** first (Admin → Extensions). Then, in `<data>/_data_/_default_/configs/application.ini`:

```ini
[webmail]
allow_additional_accounts = On

[plugins]
enable = On
enabled_list = "two-factor-auth,multi-account-2fa"
```

The admin panel offers the same switches (Extensions, and the additional accounts option). The `application.ini` route is the one that was tested.

> **If you ever disable or remove this plugin, disable additional accounts too.** Otherwise linked accounts open without their code again.

## Using it

1. Sign in to **each** mailbox directly once and set up 2-step verification (Settings → 2-Step Verification). Save the backup codes.
2. Sign in to your main mailbox.
3. User menu → **Add account**: address, password and that account's code.
4. Switch from the same menu.

Backup codes work for a direct sign-in, **not** for linking: use the authenticator code.

To remove a link, delete the account in Settings → Accounts. The mailbox itself is not touched.

### Signing out

- **Logout** while a linked account is open signs out of **that account only**. It is unlinked, and you land on the main account; the other linked accounts stay open.
- **Logout** on the main account ends the session. SnappyMail keeps the linked accounts inside the main session (their passwords are encrypted with its key), so they go too.
- Each sign-in of the main account starts with **no linked accounts**; add them again (the remembered browser skips the code). A sign-in in another browser also resets the list.

## Settings

Admin → Extensions → Linked Account 2FA, or `<data>/_data_/_default_/configs/plugin-multi-account-2fa.json`:

```json
{"plugin": {"remember_days": 30, "require_enrolled": true, "max_attempts": 5, "lock_minutes": 10}}
```

| Setting | Default | Meaning |
|---|---|---|
| `remember_days` | 30 | how long a browser is remembered |
| `require_enrolled` | true | refuse to link accounts without 2FA; `false` links them freely |
| `max_attempts` | 5 | wrong codes before linking that account is locked |
| `lock_minutes` | 10 | lock duration and counting window |

To make 2FA mandatory for everyone, use `force_two_factor_auth` of the Two Factor Authentication plugin.

## How it is enforced

The check runs on the server, on the **IMAP, SMTP and Sieve login of a linked account**, after the password was accepted:

- adding, switching, the unread counter, mail import, reading and sending all have to log in there, whatever request triggered them (a domain that sends through PHP `mail()` does not log in to SMTP, so the check also runs just before that send);
- a code is never checked for someone who does not know the password;
- it does not depend on action names. SnappyMail builds the method name from the HTTP verb plus the action, so a guard on action names could be bypassed on web servers that accept unusual verbs.

The browser script only asks for the code at a convenient moment. The remembered browser is an HttpOnly cookie signed with the installation salt and bound to the main account, the linked account and a fingerprint of the linked secret.

## Limitations

Read these before relying on it.

- It protects the **webmail only**. IMAP and SMTP clients still need just the password. Restrict or close those ports if that matters.
- Anyone who administers the server can read the stored data.
- The attempt counter is not atomic: parallel requests can get a few extra guesses. Keep an IP-based rate limit (for example fail2ban) in front.
- SnappyMail keeps a linked account's webmail settings (identities, signature) in a subfolder of the main account's data, apart from that mailbox's own settings.
- While a linked account is active, the "2-Step Verification" settings page still manages the **main** account.
- Accounts linked before installing are asked for their code the next time they are opened.
- It relies on SnappyMail internals. Test again after upgrading.

## Troubleshooting

| Symptom | Cause and fix |
|---|---|
| No "Add account" in the menu | `allow_additional_accounts` is off |
| No code field in the add dialog | plugin not enabled, or old assets cached: reload the page |
| `linked-2fa:not-enrolled` (API and logs; the screens show the translated text) | set up 2FA on that account with a direct sign-in first |
| `linked-2fa:required` / `invalid` | give the current code of the **linked** account |
| `linked-2fa:locked` | wait for the lock to expire |
| Right code refused | check server and phone clocks; a code cannot be reused right away |
| Phone lost | use a backup code to sign in, or delete `<data>/_data_/_default_/storage/<domain>/<user>/two_factor` and set up again |

## Testing

`tests/e2e.js` runs 47 checks in a real browser, including direct API calls, a tampered cookie, the attempt lock and revocation. Use a **throwaway** installation: it creates 2FA secrets.

It needs two mailboxes without 2FA, `force_two_factor_auth` enabled in the Two Factor Authentication plugin, both plugins enabled and an English interface. The PHP mail checks also need `SNAPPYMAIL_CONTAINER` (name of the throwaway webmail's docker container, to switch a domain to PHP mail); without it they are skipped.

```bash
cd tests && npm install
BASE_URL=http://localhost:8888/ \
MAIN_EMAIL=a@example.test MAIN_PASSWORD=... \
LINKED_EMAIL=b@example.test LINKED_PASSWORD=... \
npm test
```

Set `BROWSER_CHANNEL=chrome` to use Chrome instead of Edge, and `SHOT=fail.png` to capture the screen on an error.

`node tests/langs.js` needs nothing installed and checks that all 38 languages SnappyMail ships have a complete translation file.

## Contributing

Issues and pull requests are welcome. Please run the test and say which SnappyMail version you used. Report security problems privately to the author before opening a public issue.

## Licence and credits

MIT. Built for [SnappyMail](https://github.com/the-djmaze/snappymail) by the-djmaze, on top of its Two Factor Authentication plugin (SnappyMail Team, MIT). This project is not affiliated with SnappyMail.
