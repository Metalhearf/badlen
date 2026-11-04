---
title: From your bank
description: The optional reading of a current account at its bank, through an application of your own, what it reads, how to set it up, how often it reads, and where its state is shown.
sidebar:
  order: 6
---

Badlen can read a current account's booked operations at its bank, through an application of
your own at Enable Banking, a reading service that holds the registration banks require. It is
off unless the person running the instance turns it on, and each reader brings their own
application: its key stays on your instance, and no account of anyone else's goes through it.

## Current accounts only

It reads **current accounts** only: their booked operations and their booked balance. Pending
operations are left out, because their wording changes once they book.

Banks do not offer savings books, PEAs, life insurance contracts or card accounts through this
channel. Those stay on the balances you state each month, [by hand](/getting-data-in/by-hand/) or
[from a statement](/getting-data-in/from-a-statement/). A card that repeats every purchase on its
current account is never read as an account of its own.

## Setting it up

The person running the instance turns it on first:

1. Set `BANK_SYNC_ENABLED=true` in `.env` and restart (see
   [Configuration](/install/configuration/)).
2. In **Settings → Administration**, the **Bank connection** switch is on by default. Turning it
   off closes the reading for every reader without touching the file.

Then each reader:

1. Create an application of your own in the Enable Banking control panel, in **restricted
   production** mode. It reads your own accounts, which is all Badlen needs, and asks for no review.
2. Add `https://badlen.fr/bank-return/` to its **Redirect URLs**. Leave the widget and webhook
   origins empty.
3. In the control panel, link to that application the bank accounts you want read.
4. In Badlen, under **Settings → Syncs**, **Bank reading key**, enter the **Application
   identifier** and choose the application's private key, the `.pem` file. The key is stored
   encrypted, and none of its characters is shown again.
5. On the same tab, press **Connect a current account**, pick the account if you have
   several, then your bank's country and name. Your bank's own page opens; once you approve, it
   sends you back to Badlen.

When the bank opens several current accounts at once, Badlen links the one it already knows by its
bank identifier, or the only current one. Otherwise it asks which one this is, within the hour the
bank allows.

## How the reads work

- **The first read** takes the whole history the bank serves in the hour after you approve. On an
  account whose operations already came in from statements, it starts the day after the last one,
  so a line the bank words differently is not written twice.
- **Afterwards** Badlen reads each linked account four times a day, at 01:00, 07:00, 13:00 and 19:00
  by the server's clock, which is what the bank allows without you present. **Sync** reads at once.
  Each read starts a week before the previous one, because a bank lists some operations days after
  their booking date; the statement import's duplicate check keeps them single.
- **The access lasts** as long as the bank grants it, 180 days at most. Two weeks before its end, a
  notice above every page offers to renew it. Renewing goes straight back to the same bank, and the
  accounts it reads keep their history. A bank that withdraws the access early is shown the same
  way, as an account to reconnect.

## The balance rule

The bank's booked balance becomes the account's balance for the day only when it equals Badlen's:
the last balance plus every operation since, to the cent. Otherwise nothing is written and the
bank's figure is shown beside Badlen's, with the gap. A gap younger than a day is usually the bank
counting an operation it has not listed yet; one that outlasts a day of reads may be an operation
missing from Badlen, or in it twice.

## The Syncs tab

**Settings → Syncs** (`/reglages/synchronisations`) lists every source that keeps an account up to
date by itself, and the keys Badlen reads them with. Each bank connection shows its bank, when the
access ends and the days left, then each account it reads: its value, its state (up to date,
waiting for the bank, balance gap, to renew, to reconnect, read failing with the reason, or account
to choose), its last read, its next one, how many operations the last read imported, and how many
of the day's four scheduled reads are left.

From there you read an account now, renew the access early or reconnect it once it has ended,
disconnect an account, open it, or connect another one. The row actions are icons, named for a
screen reader and on hover; reconnecting an ended access is written out, being the one thing
left to do on that card. Disconnecting stops the reads and keeps every operation already imported; once no
account reads through it any more, the bank is told to close the access.

The same tab lists the [crypto addresses](/your-wealth/crypto-wallet/) Badlen follows. An account's
own **Settings** tab keeps one line saying whether a bank reads it, with a link to this tab.

## Why the bank returns through badlen.fr

A bank sends you back only to an `https` address registered in the application, and a self-hosted
instance often has none, or one that differs from one reader to the next. So the bank returns to
`https://badlen.fr/bank-return/`, a static page that reads which instance started the connection and
forwards the answer there at once. It keeps nothing. The code it forwards is of use only with your
private key, which stays on your instance, and your instance refuses an answer it did not sign or
that is more than an hour old.

An operator who prefers a page of their own sets `BANK_SYNC_RELAY_URL` to its address, and
registers that address in the application instead.
