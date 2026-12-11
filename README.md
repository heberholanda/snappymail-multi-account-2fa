# SnappyMail Multi-Account 2FA

**Keep several mailboxes open in [SnappyMail](https://github.com/the-djmaze/snappymail) and switch between them with one click, while each one keeps its own two-factor code.**

SnappyMail already lets one session hold several accounts ("Add account"), and it has an official two-factor plugin. The two do not combine: the code is only asked for the account you sign in with. A linked account opens without its own code, so the main account's second factor becomes the key to all of them.

This plugin closes that gap. The mailboxes stay independent: each has its own password and its own TOTP secret, so each can be moved, backed up or revoked on its own.

| | SnappyMail alone | With this plugin |
|---|---|---|
| Several accounts in one session | yes | yes |
| Linked account asks its own code | no | yes, once per browser |
| Switching afterwards | one click | one click |
