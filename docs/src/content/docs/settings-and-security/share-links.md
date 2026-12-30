---
title: Share a read-only link
description: A link to a few charts of your estate for someone with no account, with an end date, an optional code, and a revoke button.
sidebar:
  order: 8
---

**Settings → Access → Share a read-only link.** A link opens a page with the charts you chose,
for someone who may have no account on this instance: an accountant, a relative, a notary. The
page changes nothing and reaches nothing else.

## Creating a link

Each link has its own settings:

- **Who it is for.** A note for you alone, so the list of links reads like a list of people.
  The person who opens the link never sees it.
- **Which charts.** Net worth with its curve over one year, allocation by asset class, and
  spending by category over one year. The first two are ticked, and at least one must stay
  ticked.
- **Proportions or amounts.** Proportions is the default. The page then carries no amount at
  all: the change is a percentage, the curve an index that starts at 100, the allocation and the
  spending shares in percent. The amounts never leave the instance. Choose **Amounts** to add the
  euro figures.
- **How long.** 7, 30 or 90 days, 30 by default. The page names the end date.
- **A 6-digit code.** On by default. Give it separately from the link, in another message. Five
  wrong codes close the link for the day.

Creating a link asks for your password, because a link outlives the session that made it. No
two-factor code is asked. The instance looks a link up by a fingerprint of its secret, and also
keeps the secret itself encrypted, so the list can give the address again from any browser, after
a sign-out too.

## The list

The card lists your live links, each with its note, its charts, its mode, its end date, how
many times it was opened and when last, its code, **Copy** (its address), **Open** (the page as the person sees it) and **Revoke**.

**Revoke** takes effect on the next request: the page stops opening at once. A link that was sent
is never edited, so the person never sees more than they were given. To change the charts,
revoke the link and create another.

## The page seen from outside

The address looks like `https://your-instance/lien#…`. The long secret sits after the `#`, which
a browser never sends to a server: it stays out of the server's logs, the proxy's logs and link
previews in a messaging app. The page asks the instance for its charts with the secret in the
body of one request, and shows whose estate it is and until when. It needs no sign-in and asks
search engines not to index it. An expired, a revoked and an unknown link all answer the same
way: _This link no longer works._

## Reaching the page

A link opens only for someone who can reach the instance. On a home network that means your
home network or your VPN. Reaching a person outside needs the instance to be exposed at an
address you chose; see [Behind a proxy](/install/behind-a-proxy/) before you send a link
to anyone beyond your own network.
