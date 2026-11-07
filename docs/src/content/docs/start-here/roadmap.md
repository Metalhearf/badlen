---
title: Roadmap
description: The ideas under consideration today, and what has been decided against, with the reason for each.
---

This page is the maintainer's vision of the project. Nothing on it is confirmed or binding, and
any entry can change or be withdrawn. No entry carries a date or a version number.

The first section lists ideas the maintainer would like to build. The second lists what has
been turned down, with the reason. Read that second list before you install: those capabilities
were weighed and refused, so they are not coming. When a subject was discussed in the open, its
entry ends with a link to the thread.

## Under consideration

- A video presentation of the product, for people who would rather watch than read.
- Reading the statement your bank gives you from the interface, without going through the MCP
  server. [How it stays current](/how-it-works/limits/#not-yet) describes the gap.
- A first tagged release.

## Decided against, and why

### No bank access held by Badlen

Badlen will never hold a bank registration, ship a key of its own, or ask for your bank
password. A current account is read through an application each reader creates for themselves
([From your bank](/getting-data-in/from-your-bank/)); a connector run by Badlen's authors, or
one that routes every user through a single company, is decided against.

<details>
<summary>Why a bank will not answer software installed on your own machine</summary>

In the European Union, reading someone's payment accounts is a regulated activity. A bank
answers only a registered, insured and supervised entity, and checks that registration
cryptographically on every call. A program that a thousand people install on a thousand
machines has no such entity behind it.

So the reading goes through a registered service, under an application that is yours: you
sign up, you approve the access at your bank, and the key stays on your machine. Nothing of
yours passes through Badlen's authors.

[How Badlen reads a bank](/how-it-works/reading-a-bank/) makes the whole argument, with the
legal texts and sources.

</details>

### No source that needs a paid contract

A price source ships only if a self-hoster can reach it without signing anything. An optional
key that only raises a free rate limit is fine, and the product accepts those.

<details>
<summary>Why a paid source would break a published feature for everyone else</summary>

A provider behind a paid contract, or one that activates an application only after verifying
a company, cannot be added however good it is. The feature would work for those who pay and
fail for everyone else.

</details>

### No investment advice

Advice applies rules to the figures you entered and tells you what they show. It will not
recommend a product, a purchase or a sale, and no screen will ever rank one investment above
another.

<details>
<summary>Why this is not an adviser, and where the product says so again</summary>

The product is not a regulated adviser, and it knows nothing about you beyond what you typed
into it. The course says so under its chapters, and the simulators say it again on the page
where a success rate could most easily read as a promise.

</details>

### No measurement inside the application

An installed instance contacts none of this project's servers and sends no measurement
anywhere. There is no telemetry setting because there is no telemetry: the project does not
count the people who use it to look at their own wealth. The site you are reading is online and
does measure visits; the [privacy page](https://badlen.fr/privacy/) says what a visit leaves behind.

### No official hosted Badlen

There is no public Badlen to sign up to. The [demo](/start-here/demo/) runs in
your browser and keeps nothing. The maintainer offers nothing official, so treat anything calling
itself an official hosted Badlen with suspicion. This page will say so if that changes.

## Asking for something that is not on this page

[Getting help](/help/getting-help/) says where each kind of request goes. For a capability
you want, open an issue with the feature request template, which asks what you need it for. If
you cannot put it that way yet, start a Discussion. When a discussion ends in a decision, the
decision is added here with a link back to the thread.
