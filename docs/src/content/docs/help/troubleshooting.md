---
title: Troubleshooting
description: 'What goes wrong once the application is running: refusals, a statement that will not import, a missing price, a bank that stopped reading, a lost second factor, a restore, and where each one is settled.'
sidebar:
  order: 2
---

This page is about an instance that is **up and answering**. A stack that will not start at
all is covered in [Startup failures](/administration/startup-failures/).

| What you see                                                  | What it is                                                                            |
| ------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| `Too many attempts. Try again in …`                           | The rate limit on the routes that check a secret: ten a minute, per address           |
| `Just refreshed: try again in n seconds`                      | The two-minute cooldown on a hand-made price refresh                                  |
| `… is unreachable right now. No value was made up`            | An outside price source did not answer; nothing was invented in its place             |
| `The stored key is unreadable`                                | A provider key sealed under a `SECRET_ENCRYPTION_KEY` this instance no longer runs on |
| `Code required`, with a correct code                          | Same cause, on your two-factor secret                                                 |
| `This file is too large to be sent in one go (25 MB at most)` | An export bigger than the body limit                                                  |

## Signing in sends you back to signing in

The sign-in succeeds, the application opens, and the first navigation lands on the sign-in
page again with no explanation. That is `COOKIE_SECURE=true` on a cleartext address: the
browser keeps the cookie on an HTTPS origin and drops it on a plain one, `localhost`
excepted. Go through the proxy, or set it to `false` while there is no HTTPS in front, as
[Behind a proxy](/install/behind-a-proxy/) explains.

## One person's mistyping locks out the house

The limit above is counted per address, and behind a reverse proxy every request arrives from
the proxy, so the whole household shares one budget of ten. For the same reason every session
under **Settings → Security** shows the same address. `TRUSTED_PROXY_HOPS` restores the real
address in both cases, and [Behind a proxy](/install/behind-a-proxy/) says what number to put
there and what a positive value assumes about your network.

## Your phone is lost, with the second factor on it

Sign in with a recovery code, then regenerate the set. Moving 2FA to a new phone, or getting in
with neither the phone nor a code, is covered in
[A lost phone](/settings-and-security/security/#a-lost-phone).

## A statement will not import

Lines skipped as **Already in the account** or **Deleted earlier** are not failures. For a line
among **Unreadable lines** or a file refused whole, see
[When the file is refused](/getting-data-in/from-a-statement/#when-the-file-is-refused).

## A price is missing or will not move

Three different things look alike on a line. A **refresh asked for twice** waits out a
two-minute cooldown and says how long is left. A **source that is down** is named, and no
figure is invented in its place. A **quote in another currency** is stored but never
converted, so no total uses it and the currency is printed beside the line.

A line with no price at all is left out of every total rather than counted at zero, and the
total says how many lines it is missing. When the security is matched to the wrong listing, or
no source quotes it, the administrator forces its symbol or types its price under
[Prices and sources](/administration/prices-and-sources/).
[A missing or wrong price](/your-wealth/holdings/#a-missing-or-wrong-price) covers every note a
line can carry.

## The bank stopped reading an account

**Settings → Syncs** shows each linked account's state and, when a read fails, the reason. The
access a bank grants lasts 180 days at most: two weeks before the end a notice above every
page offers to renew it, and once it has ended the account is marked to reconnect. A bank
that refuses further reads for the day is tried again at the next scheduled read.
[From your bank](/getting-data-in/from-your-bank/#when-something-goes-wrong) lists every
message. If no bank reading is offered at all, the instance has not turned it on.

## A restore that stopped halfway

A restore is not atomic: it writes table after table, so an interrupted one leaves some
tables restored and some not, with no error page. **Import the same file again**: every row
is matched on a natural key, so what landed is skipped and what did not is written.
[Restoring an export](/administration/restore/). A Badlen file refused outright is covered in
[When the file is refused](/getting-data-in/from-a-file/#when-the-file-is-refused).

## Two things a restored instance cannot open

An instance restored under a different `SECRET_ENCRYPTION_KEY` holds a provider key and a two-factor
secret it cannot read, while every figure around them comes back. [Restoring under another
key](/administration/reload-dump/#under-another-key) explains how to recover from both.

## The interface is one build behind

After an update a tab that was already open is served by its own service worker, out of
cache, and a line at the bottom of the screen offers to reload. Take it: it refreshes the
worker first, so what comes back is the new build.
[Updating an instance](/administration/updating/) says when that offer cannot appear.

If none of this is your symptom, [Getting help](/help/getting-help/) is where to report it.
