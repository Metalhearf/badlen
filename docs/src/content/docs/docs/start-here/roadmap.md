---
title: Roadmap
description: What the maintainer is interested in building, what has been decided against and why, and the difference between a refusal and a gap that is simply not built yet.
---

Two lists. The first holds what the maintainer is interested in building, the second what
has been decided against, with the reason beside it. Neither carries a date or a version
number, and the first is not a commitment: it says what somebody is interested in, which is
not the same as what somebody has promised.

The second list is the firmer of the two, and it is the one worth reading before you
install. A refusal here is a decision, not an oversight, and in every case it exists so that
nobody builds a plan on a capability that is never going to arrive.

Where a subject has been discussed in the open, the entry ends with a link to the thread, so
that the argument is readable rather than summarised.

## Under consideration

:::caution[Three examples, not a plan]
The entries below show the shape an entry takes. They are examples, and the maintainer
replaces or removes them. Nothing in this section is promised, scheduled or started.
:::

### Example: importing a statement from the interface

Operations get in one at a time from the register, or in batches through the public API. The
missing half is the one in front of it: something that reads the CSV, OFX or QIF file a bank
hands you, and a screen to drop it on.
[Limitations](/docs/start-here/limits/#no-statement-import-from-the-interface) states what
exists today.

Discussion: none opened yet.

### Example: a second currency

Every total is in euros and nothing converts money, so an account declared in another
currency is refused at creation and a quote that comes back in one is counted apart. Every table
that carries an amount already carries its currency beside it, so what is missing is a rate
source and the reading that goes with it, not a redesign.

### Example: an account type the product does not cover

The account types already cover the ordinary shapes of a French household. A new one is
worth an entry here when it brings a behaviour of its own rather than a label, which is what
a [feature request](/docs/help/getting-help/) is asked to describe.

## Decided against, and why

### No bank synchronisation

Nothing in Badlen signs in to a bank, and nothing will. Reading somebody's payment accounts
is a regulated activity in the European Union, and the gate is an identity rather than a
price: a bank answers a registered, insured, supervised entity, and verifies that
registration cryptographically on every call. A program a thousand people install on a
thousand machines has no such entity behind it.

The other route, the one comparable projects take, is to ask you for the credentials of an
aggregator you signed up with yourself. That is refused for a different reason: it would put
a copy of your accounts on a company's servers, which is the one thing installing this
software on your own machine was meant to avoid.

[Limitations](/docs/start-here/limits/#no-bank-sync) carries the whole argument, with the
texts and the sources behind it. A crypto wallet is the single exception, and only because a
public address is not a credential.

### No source that needs a paid contract

A price source ships only if a self-hoster can reach it without signing anything. A provider
behind a paid contract, or one that activates an application only after a company has been
verified, is a request that cannot be taken whatever its merits: it would make a published
feature work for whoever pays and fail for everybody else. Optional keys that merely raise a
free rate limit are a different thing, and the product takes those.

### No investment advice

Advice reads rules over the figures you entered and tells you what they say. It will not
recommend a product, a purchase or a sale, and no screen will ever rank one investment above
another. The product is not a regulated adviser and knows nothing about you beyond what you
typed into it; the course says the same thing above its own chapters, and the simulators
repeat it on the page where a success rate could most easily be read as a promise.

### No measurement inside the application

An installed instance contacts no server of this project's and sends no measurement
anywhere. There is no telemetry switch to find, because there is nothing to switch off: a
reader looking at their own wealth is not an audience to count. The documentation site is
measured, which is a different thing on a different machine, and the
[privacy page](/privacy/) says exactly what a visit to it leaves behind.

### No hosted instance

There is no public Badlen to sign up to, and the demonstration account the documentation
describes is one your own instance carries. A hosted instance would mean holding other
people's figures on a machine of the project's, which contradicts the one promise the
product makes about where its data lives.

## Not refused, only unbuilt

The two lists above do not cover everything, and the gap between them matters. A capability
that is absent today is not refused by that absence:
[Limitations](/docs/start-here/limits/) sorts what Badlen does not do into the structural
limits it will not grow out of and the gaps that are simply not built, and it is the page to
read before deciding that something is off the table.

## Asking for something that is not on this page

[Getting help](/docs/help/getting-help/) names the two doors. A capability you want goes to
the issue tracker under the feature request template, which asks for the need rather than
the implementation; anything you cannot yet state that way goes to Discussions. What comes
out of a discussion as a decision lands on this page, with a link back to the thread.
