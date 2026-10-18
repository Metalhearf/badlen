---
title: Getting help
description: The two places to send a report, the five things that make one actionable, and the one kind of problem that must never be public at all.
sidebar:
  order: 3
---

The repository takes reports in two places, and what you hold decides which one you use. A defect you can
reproduce and a feature you want go to the
[issue tracker](https://github.com/Metalhearf/badlen/issues), under one of two templates. A
question, a problem you cannot name yet and help getting an installation up go to
[Discussions](https://github.com/Metalhearf/badlen/discussions). Neither is a support desk: an
answer is a best effort, not a service commitment, in the discussions as anywhere else.

:::danger[A vulnerability is neither an issue nor a discussion]
Report it privately, through
[Security → Advisories → Report a vulnerability](https://github.com/Metalhearf/badlen/security/advisories/new).
If private reporting is unavailable to you, open a public issue saying only that you have a
security report and asking for a channel, with no details.
[SECURITY.md](https://github.com/Metalhearf/badlen/blob/main/.github/SECURITY.md) has the
scope and what a useful report carries.
:::

## Before you write

Read [Troubleshooting](/docs/help/troubleshooting/) for what breaks in a running application, and
[Startup failures](/docs/administration/startup-failures/) for a stack that will not come up.
Most first reports are one of those, and both name the log line to look at.

## A bug report

The template asks for five things, and the last three are what decide whether anybody can
act on it:

- **What happened**, and what you expected instead.
- **Steps to reproduce**, numbered from a screen you can name.
- **Area**: the interface, accessibility, the API, import and restore, prices and
  integrations, auth and sessions, deployment, or not sure.
- **Version**, as **Settings → About** reports it. A `-dev` suffix means a build made from
  `main` rather than from a release, which is worth saying as it stands.
- **Environment**: how you run it, and the browser if the problem is in the interface.

A logs box takes `docker compose logs app` or the browser console where either is relevant.

:::caution[Scrub the figures first]
Badlen holds your financial data, and an issue is public and permanent. Take the amounts,
the account numbers and the names out of anything you paste, a log excerpt and a screenshot
included.
:::

## A feature request

The other template asks for the need rather than the implementation: what is impossible or
tedious today, how you imagine it working if you have an opinion, and the area it falls in.

One field is worth filling in properly. A request for a new data source asks **which
provider**, and whether it has a free or keyless endpoint: Badlen only ships sources a
self-hoster can reach without a paid contract, so a provider behind one is a request that
cannot be taken whatever its merits.

## A question that is not a report

[Discussions](https://github.com/Metalhearf/badlen/discussions) takes it, and so does
anything you cannot yet state as steps: an installation that will not come up, a figure that
does not read the way you expected, a choice you are weighing. Say which page of this site
you read and what it left open. That is also how a page here gets fixed. What comes out of a
discussion as a reproducible defect becomes an issue afterwards.

Changing something yourself is [Contributing](/docs/contributing/).
