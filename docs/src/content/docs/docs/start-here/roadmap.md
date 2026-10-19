---
title: Roadmap
description: The ideas under consideration today, and what has been decided against, with the reason beside it.
---

"Under consideration" gathers the ideas the maintainer would like to build. "Decided
against, and why" lists what has been refused, with the reason beside it. Neither carries a
date or a version number.

This page is the maintainer's vision of the project: nothing on it is confirmed or binding,
and an entry can be withdrawn or changed.

Read the refusals before you install. Each one was weighed and turned down, so the capability
is not coming. Where a subject has been discussed in the open, the entry ends with a link to
the thread.

## Under consideration

- A video presentation of the product, for whoever would rather watch than read.
- A complete redesign of the logo, carried through everywhere it appears: an SVG mark that
  introduces Badlen, most likely a woollen sock (the French _bas de laine_, where savings are
  kept) with a coin going in or out. It would come in black and white, square, round and on a
  transparent background, as a small reusable set.
- Reading the statement your bank hands you, from the interface, for whoever does not go
  through the MCP server. [Limitations](/docs/start-here/limits/#no-statement-import-from-the-interface)
  describes the gap.
- A first tagged release.
- A public demonstration that rebuilds itself at a regular interval, so that whatever a visitor
  damages there disappears on its own.

Asking for something that is not on this page has its own section at the end.

## Decided against, and why

### No bank synchronisation

Nothing in Badlen signs in to a bank, and nothing will. A crypto wallet is the single
exception, because a public address is not a credential.

<details>
<summary>Why a bank will not answer software installed on your own machine</summary>

Reading somebody's payment accounts is a regulated activity in the European Union: a bank
answers a registered, insured, supervised entity, and verifies that registration
cryptographically on every call. A program a thousand people install on a thousand machines has
no such entity behind it.

The other route, the one comparable projects take, is to ask you for the credentials of an
aggregator you signed up with yourself. That is refused for a different reason: it would put
a copy of your accounts on a company's servers, which is the one thing installing this
software on your own machine was meant to avoid.

[Limitations](/docs/start-here/limits/#no-bank-sync) carries the whole argument, with the texts
and the sources behind it.

</details>

### No source that needs a paid contract

A price source ships only if a self-hoster can reach it without signing anything. Optional keys
that merely raise a free rate limit are a different thing, and the product takes those.

<details>
<summary>Why a paid source would make a published feature fail for everybody else</summary>

A request for a provider behind a paid contract, or for one that activates an application only
after verifying a company, cannot be granted whatever its merits: it would make a published
feature work for whoever pays and fail for everybody else.

</details>

### No investment advice

Advice reads rules over the figures you entered and tells you what they say. It will not
recommend a product, a purchase or a sale, and no screen will ever rank one investment above
another.

<details>
<summary>Why this is not an adviser, and where the product says so again</summary>

The product is not a regulated adviser and knows nothing about you beyond what you typed into
it; the course says the same thing above its own chapters, and the simulators repeat it on the
page where a success rate could most easily be read as a promise.

</details>

### No measurement inside the application

An installed instance contacts no server of this project's and sends no measurement
anywhere. There is no telemetry switch to find, because there is nothing to switch off: a
reader looking at their own wealth is not an audience to count. The site you are reading is
served online and measured, which is a different thing; the [privacy page](/privacy/) says
what a visit to it leaves behind.

### No official hosted Badlen

There is no public Badlen to sign up to, and the demonstration account the documentation
describes is one your own instance carries. The maintainer offers nothing official, so
anything presenting itself as an official hosted Badlen is not, and deserves your suspicion.
This page would be updated if that changed.

## Asking for something that is not on this page

[Getting help](/docs/help/getting-help/) says where each kind of request goes. A capability
you want goes to the issue tracker under the feature request template, which asks what you
need the capability for; anything you cannot yet state that way goes to Discussions. What
comes out of a discussion as a decision lands on this page, with a link back to the thread.
