---
title: Changelog
description: 'Badlen has not been released yet: no tag, no version to install, and one entry naming what was built before a first release.'
---

Badlen has never been released. The repository carries no tag, so every instance runs a
build made from `main`, and **Settings → About** reports it with a `-dev` suffix. There is
no version number to install, none to compare an instance against, and no date announced
for one.

That is the most useful thing this page can say today, and it is why what follows is not a
list of versions. It is one entry naming what has been built so far, by capability rather
than in the order the work happened. Releases will be added above it, newest first, the day
there are any.

:::note[The consequence on a running instance]
Between two builds made from `main` the version does not move, so an open tab has nothing
to compare and is not offered the reload it would be offered after a release.
[Updating an instance](/docs/administration/updating/) says what to do about it in the
meantime.
:::

## The entry a release gets

One heading per released version, with the day it was cut, and under it what changed for
somebody using the product: the capability it adds, the behaviour it changes, and anything
an operator has to do on the way, such as a variable to set before the new image starts.
Work that only moved inside the code is left out. A reader who skipped three versions
should be able to read three entries and know what is different on their screen.

## Before the first release

All of it is in the product today, and the page linked from each paragraph describes it in
full. Nothing below is dated, because none of it belongs to a version yet.

### Accounts, and what they hold

The account types cover the ordinary shapes of a French household: current and savings
accounts, equity savings plans, securities accounts, life insurance, crypto wallets,
crowdlending, property, loans and physical objects. They are filed under categories, each
with a screen of its own, and each account opens a sheet of its own.
[Accounts](/docs/your-wealth/accounts/) is the way in. A securities account carries
[lines](/docs/your-wealth/holdings/) declared by their ISIN, each with its dated buy and
sell orders behind it; a property carries its description and the loan that funds it, in
[Real estate](/docs/your-wealth/real-estate/); a
[crypto wallet](/docs/your-wealth/crypto-wallet/) is declared by its chain and its public
address, and reads its own balance from the chain.

### Operations, and the categories they are filed into

Every account carries a register of operations, searchable and filtered by account,
category, direction and period, each operation taking a note you write yourself.
[Operations](/docs/your-wealth/transactions/) describes it. The category tree ships filled,
income and internal transfers included, and the rules you write once file what arrives
afterwards in one pass, as
[Categories and rules](/docs/your-wealth/categories-and-rules/) explains.

### Prices, from sources that ask nothing of you

A line declared by its ISIN is priced without you typing anything, through a chain of
public sources, and a coin and a watched wallet the same way. Every total says how old the
quote under it is, an unpriced line is counted apart rather than as a zero, and a quote that
comes back in another currency is kept out of the figures instead of being summed into
them. [Limitations](/docs/start-here/limits/) names every server a running instance calls
and what each one is asked for.

### The history, and the three readings of it

An instance records its own net worth every night and reconstructs the history of a line
from its dated orders. [Evolution](/docs/planning/evolution/) draws the allocation drift and
the portfolio's change; [Performance](/docs/planning/performance/) offers the two readings
that answer different questions, the whole estate in euros and the invested portfolio as a
percentage, against a reference index you pick; [Fees](/docs/planning/fees/) collects what
each platform and each product has cost you.

### Budget, goals and projections

[Budget](/docs/planning/budget/) reads a perimeter of accounts you choose over the windows
you choose. [Goals](/docs/planning/goals/) opens on the safety cushion the rest of the
product refers back to, and holds the goals you fund by linking accounts to them.
[Projections](/docs/planning/projections/) compounds what you hold against milestones you
set, and states a [financial independence](/docs/planning/financial-independence/) figure.
Beside them, the [simulators](/docs/planning/simulators/) answer a question each without
touching your data.

### Advice, and the course beside it

[Advice](/docs/your-wealth/advice/) reads rules over the figures you entered and writes
cards sorted by severity, with a health score above them. It makes no external call and no
model is involved. [Learn](/docs/planning/learn/) is a finance course with quizzes, a
glossary and a wealth pyramid, written against French tax rules, and
[Progress](/docs/first-steps/progress/) counts the small things left to do, each naming what
the application can tell you once it is done.

### Your data, and every way out of it

The [JSON export](/docs/settings-and-security/export-your-data/) takes your own data out,
plain or sealed with a passphrase, and the same file goes back in. An operator has the
[database backup](/docs/administration/backups/) beside it, the
[restore](/docs/administration/restore/) procedure, and a drill to prove the backup before
needing it. Erasing your financial data without deleting your account, and
[deleting the account](/docs/settings-and-security/delete-your-account/) itself, are both
gestures of your own.

### Signing in, and what an API key opens

A password policy that refuses a guessable password, two-factor authentication over TOTP
with recovery codes, the list of your open sessions, and a reset that goes by mail when a
server is configured and to the application log when none is:
[Password and 2FA](/docs/settings-and-security/security/) covers them.
[API keys](/docs/automation/api-keys/) are issued by scope and are what the
[MCP server](/docs/automation/mcp-server/) and
[statement import](/docs/automation/import-statements/) are reached with.

### The interface, in two languages and on a phone

The whole application reads in French or English, switched in Settings, and
[Appearance](/docs/settings-and-security/appearance/) carries the palettes, each in a light
and a dark variant. One switch blanks every amount in the application. Dates are read and
written in the notation you picked, the screens hold together on a phone and on a tablet,
and the contrast, the touch targets, the focus rings and the names a screen reader reads out
are measured rather than assumed, as [Accessibility](/docs/help/accessibility/) states.

### Running an instance

One image serves the interface and the API, applies its own migrations before it serves, and
refuses to answer on a migration that failed. [Install](/docs/install/requirements/) is the
path in. An administrator opens or closes sign-ups, switches the read-only demonstration
account on, and lists the users of the instance, each of whom holds an estate the others
cannot see. [Administration](/docs/administration/users/) is their half of the product.

### This documentation

The site you are reading is part of the same work: every page in English and in French, a
gallery of the product's screens, and a reference of the public API generated from the code
rather than written by hand.
