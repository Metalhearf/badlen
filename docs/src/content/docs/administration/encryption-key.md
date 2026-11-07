---
title: Restoring under another key
description: The half of a dump that survives a restore into an instance carrying a different SECRET_ENCRYPTION_KEY, the half that does not, and how to sign in anyway.
---

Restoring a `pg_dump` into an instance whose `.env` holds another `SECRET_ENCRYPTION_KEY` half
works. Every figure comes back, and so does your password. Four secrets do not: your provider keys,
your second factor, your relay's opening code and the mail server password. The dump holds them
encrypted and holds none of the key, which is in your `.env` and only there.

The figures come back untouched because none of them was ever encrypted: accounts, balances,
operations, holdings, prices, history points, categories, achievements. You sign in normally,
unless your account has 2FA on.

## Your provider keys

The row is there, the last four characters beside it are in the clear, and the value cannot be read.
Settings → Syncs marks such a key **unreadable** rather than configured, and says to paste it again;
a wallet or bank sync fails with the same sentence rather than blaming the provider. Delete the
line, paste the key, and that part is done.

## Your second factor

An account with 2FA on cannot be signed into with its authenticator any more: the code is correct
but the secret it is checked against cannot be opened, so the answer is `Code required`, the same
one an empty field gets.

The only way in left is one of the **recovery codes** printed when 2FA was turned on.

Each sign-in spends one recovery code, so turn 2FA off once you are in. Settings → Security says the
stored secret is unreadable and asks for your **password** instead of a code, since no code can be
checked any more. Confirm it and the second factor is off, the unreadable secret and the leftover
recovery codes gone with it. Sign in with your password alone from then on, and turn 2FA back on
whenever you like: that creates a secret under the key this instance actually runs on.

Only that one account is concerned, and only while its secret cannot be opened: everywhere else,
turning 2FA off still takes a code.

To keep the second factor as it is instead, generate a fresh set of recovery codes from the same
screen before you run out. That needs no code either, only the session you are already in.

## Your relay's opening code

A [relay](/settings-and-security/hand-over/) set up with an opening code keeps running, but
the code it would seal the letter with cannot be read. Settings → Hand-over says so on the relay's
card. **Code on paper**, with your password, draws a new code; print it and hand it over: the old
paper no longer opens anything. Until you do, the night the letter is due its sending
fails and is tried again the next night, which the card's journal shows.

## The mail server password

Only when the mail server was saved under Settings → Administration rather than in `.env`. The
**Mail server** card says the stored password is unreadable, and a password-reset mail or a letter
fails until an administrator types the password again on that card. `SMTP_PASSWORD` in `.env` is
not encrypted and is not affected.

## The cost of a lost key

Losing the key costs you your provider keys, a new opening code for a relay that had one, the mail
server password if it was saved on the screen, and one detour through 2FA for the accounts that had
it turned on. No figure is lost.

:::danger
`SECRET_ENCRYPTION_KEY` is still the one line to keep with the dump. Without it the restore above
is the best case; with it there is nothing to do at all.
:::

A JSON export sealed with a passphrase has none of this problem. Its secrets are re-encrypted under
the key of the instance doing the restoring, which is why a sealed backup opens on a machine that
never saw the old one.
