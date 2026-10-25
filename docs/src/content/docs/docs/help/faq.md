---
title: FAQ
description: Short answers to the questions the rest of this site leaves open, each one pointing at the page that develops it.
sidebar:
  order: 1
---

Each answer here is short and ends on a link; an answer that needs a paragraph is on the page
behind the link, and that page is the one to read.

## Getting data in

**Where do I upload my CSV?** Nowhere: no CSV, OFX or QIF reader, and no upload screen. Operations
are typed one at a time, or pushed in batches. [Import statements](/docs/automation/import-statements/)
shows how.

**Does Badlen sync with my bank?** No: it uses no aggregator, screen-scraper or open banking.
The one thing it reads alone is a crypto wallet, from its public address.
[Limitations](/docs/start-here/limits/#no-bank-sync) explains what the law asks and what
every comparable project does about it.

**Can I hold an account in dollars?** No. Nothing here converts money, so such an account is
refused at creation and a foreign quote enters no total. [Limitations](/docs/start-here/limits/)
spells out what that leaves out.

**There is no Add entry in the menu.** Three controls lead to the add screen instead, and two of
them are temporary. [Your first account](/docs/first-steps/your-first-account/) walks you through the
first one.

## Figures that look wrong

**My PEA is worth twice what it should be.** The amount box asked for its _cash_, and an account's
value is that amount plus its lines. [The amount field](/docs/first-steps/the-amount-field/) says which
box expects what.

**A line is worth nothing.** The price source could not answer, or the quote came back in a
currency nothing converts. Unpriced lines count apart. [Holdings](/docs/your-wealth/holdings/) says
where they go.

**I wrote a rule and nothing moved.** Recategorize reads only what is filed nowhere; an operation
already filed is never rewritten. [Categories and rules](/docs/your-wealth/categories-and-rules/)
covers the way around it.

**Performance and the dashboard disagree.** The dashboard reads your whole net worth; Performance
reads the invested lines alone. [Performance](/docs/planning/performance/) explains the gap.

**Every amount is a dash.** Hide amounts is on, and the eye on the dashboard and the user-menu
entry are one switch stored on your account. [Dashboard](/docs/your-wealth/dashboard/) shows where it
lives.

**The FIRE card is missing from Projections.** It inverts a year of current-account spending, so
with none on file it is not drawn. [Financial independence](/docs/planning/financial-independence/)
says what it needs.

## Keeping your data

**Backup or export?** Two copies: the JSON export is one reader's data, the `pg_dump` is the whole
machine. Take both. [Taking backups](/docs/administration/backups/) sets them side by side.

**Is my data encrypted?** Two columns are, your two-factor secret and your provider API keys. The
rest is in the clear. [What is encrypted](/docs/settings-and-security/encryption/) names every one of
them.

**My simulator figures are gone on another device.** Every simulator but Monte Carlo keeps what
you type in that browser alone, in no export. [Simulators](/docs/planning/simulators/) says which is
which.

## The instance itself

**Where is the Administration tab?** Drawn only for an account whose role is `admin`, which on a
fresh instance is whoever registered first. [Open registration](/docs/administration/registration/)
holds the rule.

**I forgot my password.** With a mail server configured the reset link is emailed to the account;
with none, which is how an instance starts, it goes to the application log, where somebody with
server access reads it. [First start](/docs/install/first-start/) shows both, and
[Configuration](/docs/install/configuration/) the `SMTP_*` variables.

**Why does the demo refuse everything?** It is read-only for every visitor: anything but a read
answers `403`, bar signing out and the JSON export. [The demo account](/docs/administration/try-the-demo/)
lists the two exceptions.

**Can several people share one instance?** Yes, each seeing their own data and none of anybody
else's. [Managing users](/docs/administration/users/) explains what an administrator can and cannot
see.
