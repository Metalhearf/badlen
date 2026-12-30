---
title: FAQ
description: Short answers to the questions the rest of this site leaves open, each one pointing at the page that develops it.
sidebar:
  order: 1
---

Each answer is short and ends on the page that develops it. An error message, or something that
stopped working, starts in [Troubleshooting](/help/troubleshooting/) instead.

## Before you install

**Does anything leave my machine, and to whom?** What you record, never. To value a security, a
coin or a wallet, the server sends its ISIN, ticker or public address to a few public services.
[Where the data comes from](/how-it-works/data-sources/) names each one.

**Is it free, and under what licence?** Yes, and open source, under the GNU AGPL-3.0: use it,
study it, modify it and share it. Anyone who distributes Badlen or offers it as an online service
must publish their changes under the same licence. For a different arrangement, write to
license@badlen.fr. [The licence](https://github.com/Metalhearf/badlen/blob/main/LICENSE) has the
full text.

**Does it work outside France?** It runs anywhere, but every total is in euros, and the course
and several simulators follow French tax rules and French figures.
[How it stays current](/how-it-works/limits/#not-yet) says what one currency
leaves out.

**Can I install it on my phone?** Yes, as a web app: the phone's browser adds it to the home
screen and it opens in its own window. It needs HTTPS with a certificate the phone trusts.
[Behind a proxy](/install/behind-a-proxy/#the-sign-in-loop) says why.

**Can I install it without Docker?** Not by any documented route: every install page runs the
two containers of Docker Compose, and no other way is tested.
[Requirements](/install/requirements/) lists what the machine needs.

## Getting data in

**Where do I upload my CSV?** On the **Account statement** tile of the add screen, or with
**Import a statement** on an account's **Movements** tab. It reads OFX, QFX, QIF and CSV files and
shows what it found before writing anything. [From a statement](/getting-data-in/from-a-statement/)
describes it, and [The six ways in](/getting-data-in/ways-in/) the other ways.

**Some lines of my statement did not come in.** The preview lists them under **Unreadable lines**,
each with its line number and the value it could not read; lines **Already in the account** or
**Deleted earlier** are skipped on purpose. A file refused whole says why.
[When the file is refused](/getting-data-in/from-a-statement/#when-the-file-is-refused) gives each
message and what to do.

**Does Badlen sync with my bank?** A current account, yes, if the instance turns it on: through
an application you create yourself at Enable Banking, up to four times a day, set up as
[From your bank](/getting-data-in/from-your-bank/) describes. Savings, brokerage and life
insurance stay on the balances you state. [How Badlen reads a bank](/how-it-works/reading-a-bank/)
explains what the law asks and why it takes your own application.

**My bank stopped syncing.** **Settings → Syncs** gives each linked account's state and the reason
a read failed. Most often the access the bank granted, 180 days at most, has ended and the account
is to reconnect. [From your bank](/getting-data-in/from-your-bank/#when-something-goes-wrong) lists
every message.

**Can I hold an account in dollars?** No. Nothing here converts money, so such an account is
refused at creation and a foreign quote enters no total. [How it stays current](/how-it-works/limits/#not-yet)
spells out what that leaves out.

**What is the Moralis key in Settings → Syncs?** The one that finds the ERC-20 tokens of a
watched Ethereum address; without it the address reports its ether alone. A free Moralis account
issues one. [Where the data comes from](/how-it-works/data-sources/#the-keys) says more.

**There is no Add entry in the menu.** Three controls lead to the add screen instead, and two of
them are temporary. [Your first account](/first-steps/your-first-account/) walks you through the
first one.

## Figures that look wrong

**My PEA is worth twice what it should be.** The amount box asked for its _cash_, and an account's
value is that amount plus its lines. [The amount field](/first-steps/the-amount-field/) says which
box expects what.

**A line is worth nothing.** The price source could not answer, or the quote came back in a
currency nothing converts. Unpriced lines are left out of totals and counted separately, and the
administrator can fix a wrong match or type a price by hand.
[A missing or wrong price](/your-wealth/holdings/#a-missing-or-wrong-price) covers both.

**I wrote a rule and nothing moved.** Recategorize reads only what is filed nowhere. Operations
already filed are offered for refiling when you save the rule: confirm the list that opens.
[Categories and rules](/your-wealth/categories-and-rules/) has the detail.

**Performance and the dashboard disagree.** The dashboard reads your whole net worth; Performance
reads the invested lines alone. [Performance](/planning/performance/) explains the gap.

**Every amount is a dash.** Hide amounts is on, and the eye on the dashboard and the user-menu
entry are one switch stored on your account. [Dashboard](/your-wealth/dashboard/) shows where it
lives.

**The FIRE card is missing from Projections.** It is computed from a year of current-account
spending, so with none on file it does not appear. [Financial independence](/planning/financial-independence/)
says what it needs.

## Keeping your data

**Backup or export?** Two copies: the JSON export is one reader's data, the `pg_dump` is the whole
machine. Take both. [Taking backups](/administration/backups/) sets them side by side, and
[Restoring an export](/administration/restore/) brings one back, and
[When the file is refused](/getting-data-in/from-a-file/#when-the-file-is-refused) explains a
refusal.

**How do I take my data with me if I leave?** Settings → Data → Your data downloads everything
your account holds as one JSON file, readable or sealed by a passphrase. There is no CSV export.
[Export your data](/settings-and-security/export-your-data/) walks through it.

**What happens if I touch nothing for six months?** Nothing breaks: quotes keep refreshing every
night, and each balance you type stays at its last figure, labelled with its date.
[How it stays current](/how-it-works/limits/#your-part) explains why. The one exception is a
relay you set up yourself: 90 days without signing in (60 or 180 if
you chose so) start its reminders.

**Can Badlen tell my family where my accounts are?** Settings → Hand-over writes a letter for them,
printed as a PDF, and can send it by email if you stop answering for a long time. It opens no
account and replaces neither a will nor a notary. [Hand over to your
family](/settings-and-security/hand-over/) explains both.

**Is my data encrypted?** Six secrets are: your two-factor secret, your provider API keys, a
relay's opening code, a read-only link's address and code and the mail server password. The rest is in the clear.
[What is encrypted](/settings-and-security/encryption/) explains each one.

**My simulator figures are gone on another device.** Every simulator but Monte Carlo keeps what
you type in that browser alone, in no export. [Simulators](/planning/simulators/) says which is
which.

## The instance itself

**Where is the Administration tab?** It appears only for an account whose role is `admin`, which on a
fresh instance is whoever registered first. [Open registration](/administration/registration/)
explains the rule.

**I lost the phone that holds my second factor.** Sign in with a recovery code, then regenerate
the set. Moving 2FA to a new phone needs a code from the old one or the key printed under the QR
code; with neither the phone nor a code, only whoever runs the server can turn it off.
[A lost phone](/settings-and-security/security/#a-lost-phone) gives each way out.

**I forgot my password.** With a mail server configured the reset link is emailed to the account;
with none, which is how an instance starts, it goes to the application log, where somebody with
server access reads it. [First start](/install/first-start/) shows both, and
[Configuration](/install/configuration/) the `SMTP_*` variables.

**Can several people share one instance?** Yes, each seeing their own data and none of anybody
else's. [Managing users](/administration/users/) explains what an administrator can and cannot
see.
