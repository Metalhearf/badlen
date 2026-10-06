---
title: Why no bank sync
description: "Why nothing here synchronises with a bank: what European law asks of whoever calls a bank's API, what that asks of software you install yourself, what the other open-source finance projects do about it, and why Badlen chose the way it did."
---

Nothing in Badlen synchronises with a bank, because nothing in it signs in to one.
Whether it does is the first question most readers arrive with, and the answer is not that
nobody got round to writing the connector. It is a question about how access to a bank
account works in Europe, and the shape of the answer decides what any self-hosted project
can and cannot offer.

Four facts carry this page, and they are worth having before the detail:

- the gate on a European bank's interface is **not a price, it is an identity**. A
  registered entity reaches an account, never a piece of software;
- **no self-hosted open-source project holds that registration.** Not one;
- the projects that do synchronise **hand the compliance to you**, and the free door that
  made this practical in Europe stopped taking new sign-ups;
- and the one thing this product is built not to do is ask you to put your bank access
  in the hands of a company you have never heard of: your credentials with some
  providers, and in every case a copy of your accounts on their servers.

## What the law asks

Reading somebody's payment accounts for them is a regulated activity in the European
Union. Directive (EU) [2015/2366](https://eur-lex.europa.eu/legal-content/EN/TXT/HTML/?uri=CELEX:32015L2366),
better known as PSD2, calls it an _account information service_ (Article 4(16)) and the
one who performs it an _account information service provider_. Article 67 gives you the
right to use such a service. It does not give a program the right to be one.

The regime is deliberately light for whoever does only that. Article 33(1) lifts most of
the authorisation procedure, and the minimum capital requirement is among the things it
lifts: a pure account information provider needs no capital at all. What survives is an
insurance obligation (Article 5(3), professional indemnity insurance or a comparable
guarantee), a file on governance, security and incident handling, and a registration with
the national supervisor, which in France is the ACPR, under
[article L. 522-11-2](https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000035410415)
of the monetary and financial code.

So far this reads like paperwork and an insurance premium. The part that closes the door
is the next one, and it is technical.

Regulation (EU) [2018/389](https://eur-lex.europa.eu/legal-content/EN/TXT/HTML/?uri=CELEX:32018R0389),
the technical standards that go with PSD2, says what a bank checks when something calls
its interface. Article 34(1) requires a qualified eIDAS certificate: an electronic seal,
or a certificate for website authentication. Article 34(2) says what has to be inside it:

> the registration number … shall be the authorisation number of the payment service
> provider issuing card-based payment instruments, the account information service
> providers and payment initiation service providers … available in the public register
> of the home Member State pursuant to Article 14 of Directive (EU) 2015/2366

The certificate carries a registration number, and that number is looked up in a public
register of registered entities. No number, no certificate; no certificate, no answer from
any bank in the Union, however good the software asking.

The seal goes further than the live calls. Article 30(3) requires a bank to hand the
technical documentation of its interface over "upon request by authorised payment
initiation service providers, account information service providers … or payment service
providers that have applied to their competent authorities for the relevant
authorisation". Even reading how the interface works is reserved to those who are
registered or in the process of becoming so.

Banks say the same thing in their own words. OP Financial Group, publishing its PSD2
interface, tells a developer that going to production means applying "for an AISP/PISP
license from a financial authority" and obtaining "valid QWAC and QSEAL certificates";
the sandbox is open to anyone, and it is a sandbox
([op-developer.fi](https://op-developer.fi/p/psd2-tpp-setup)).

**So the barrier is not a wall of money. It is a wall of identity.** PSD2 nowhere says
that free software may not read an account. It organises access around a named,
registered, insured entity, and the technical standards turn that registration into a
cryptographic object the bank verifies on every single call.

## What that asks of software you install yourself

A certificate belongs to somebody. It names an entity, that entity is registered, insured
and supervised continuously, and it answers to its supervisor for every access made
through it.

Badlen is a program a thousand people install on a thousand machines. There is no entity
behind those thousand instances, so there is no registration number, so there is no
certificate, so there is no bank on the other end of the line. What fails is not the code:
it is the shape of the distribution. Shipping a connector that works out of the box would
mean shipping a secret belonging to one registered entity to every reader, which is
exactly the thing a certificate exists to prevent.

Putting a real entity in the middle is possible, and it is the other half of the answer.
It would mean one operator standing between every reader and their bank, holding the
registration, seeing the accesses, carrying the liability. That is a centralised service
with a self-hosted front end, and it is the opposite of what installing the software on
your own machine was for.

## What the other open-source projects do

The useful check is not what Badlen does. It is what everybody comparable does, and the
answer is unanimous: **no self-hosted open-source finance project holds an account
information registration.** They fall into four cases.

**They do not connect at all.** [Ghostfolio](https://github.com/ghostfolio/ghostfolio)
lists no bank synchronisation; its data comes in by import and export, and its outside
sources are quote providers.

**You bring your own aggregator.** This is what makes a project look like it synchronises
when it does not. [Firefly III](https://docs.firefly-iii.org/explanation/data-importer/introduction/)
routes its data importer through third-party providers rather than through a bank, and
[Actual Budget](https://actualbudget.org/docs/advanced/bank-sync/) states the rule
plainly: "This integration relies on you providing your own API credentials that you will
need to get by signing up with the service provider". The project ships the plumbing; the
reader goes and becomes the aggregator's customer. The registration, the contract and the
liability are the reader's.

**They speak a client protocol, where one exists.** [GnuCash](https://lists.gnucash.org/docs/C/gnucash-manual/tools-on-line-banking.html),
through AqBanking, supports FinTS/HBCI in Germany, EBICS in Austria, Switzerland, Germany
and France ("usually available for business customers"), and OFX Direct Connect in the
United States. [Firefly III](https://docs.firefly-iii.org/references/data-importer/third-party-tools/)
reaches FinTS the same way. These protocols predate PSD2 and authenticate the reader with
their own bank credentials rather than a provider with a certificate, which is why they
work at all. Germany is the real exception: since 1 August 2019 FinTS access requires a
registered _product_, that registration is granted free of charge by the Deutsche
Kreditwirtschaft and processed in ten to fifteen working days
([fints.org](https://www.fints.org/de/hersteller/faq-produktregistrierung)). It registers
the client software, not a provider status. One country, one protocol.

**They stop.** [Maybe](https://github.com/maybe-finance/maybe), self-hostable, AGPLv3 and
the closest in ambition to this product, says in its own README that "This repository is
no longer actively maintained".

### And the bring-your-own-key route has narrowed

Firefly III and Actual both leaned on GoCardless Bank Account Data, the one European
aggregator with a free tier a private individual could sign up to. It stopped taking
newcomers. GoCardless says so on its own page: "New signups for Bank Account Data are
currently disabled"
([bankaccountdata.gocardless.com](https://bankaccountdata.gocardless.com/new-signups-disabled)).
Firefly III's documentation says "GoCardless is sunsetting this free service and
registration is unfortunately closed", and Actual's provider list carries GoCardless
marked "not accepting new accounts".

What is left asks for a company. Enable Banking, the European aggregator those projects
now point at, activates a production application "once you have signed a contract with
Enable Banking and completed the KYB process for your company", and prices by volume with
a monthly minimum ([enablebanking.com](https://enablebanking.com/docs/faq)). A restricted
mode exists for linking your own accounts only, and it is built for a personal tool or a
prototype rather than for a product thousands of people install.

So the route is not merely inconvenient today. For the reader Badlen is written for, a
household rather than a business, it is closed.

## Why Badlen chose differently

Everything above would still leave one option: ship the fields, let whoever can sign up
with an aggregator paste their credentials in. Firefly III and Actual Budget do exactly
that, and they are right to. They sell you control of your budget, and a detour through an
aggregator serves that.

Badlen sells something else: that what you record stays on the machine you installed it
on. A screen asking for an aggregator's key would ask you to authorise a company whose
name you learned on that screen to reach your bank for you, read every account and pass
the contents along. Every figure in this product would then exist twice: once on your
server, and once in a database you have no claim on.

**That is a choice, not a consolation.** The connector is not a feature sitting on a shelf
waiting for a free afternoon. It is the one thing this product would have to stop being
itself to ship. If that ever changes, it will change in a legal text, and this page will
say so.

## What gets data in instead

Files are the one route that works everywhere, for everyone, with no third party, and
they are also the route most open-source finance tools treat as the main one. Today Badlen
reads none: there is no CSV, OFX or QIF reader and no upload screen. Operations arrive
typed one at a time, or written in batches through the public API, which is the path the
[MCP server](/docs/automation/mcp-server/) takes. [Import statements](/docs/automation/import-statements/)
describes that route, and [Limitations](/docs/start-here/limitations/) says where a file
reader stands among the things this product does not have yet.

One thing does read itself: a crypto wallet declared by its chain and its public address.
Its **Synchronise** button reads the chain directly, and it asks for no credential of
yours, because a public address is not one.

Everything else is a figure you state, on a date. [Limitations](/docs/start-here/limitations/)
says what that costs you each month.

## Sources

Every claim above was read in the source named beside it. The primary texts:

- [Directive (EU) 2015/2366 (PSD2)](https://eur-lex.europa.eu/legal-content/EN/TXT/HTML/?uri=CELEX:32015L2366),
  Articles 4(16), 5(3), 14, 33 and 67
- [Commission Delegated Regulation (EU) 2018/389](https://eur-lex.europa.eu/legal-content/EN/TXT/HTML/?uri=CELEX:32018R0389),
  Articles 30 and 34
- [Code monétaire et financier, article L. 522-11-2](https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000035410415),
  registration with the ACPR

The projects and the providers, each in its own documentation:
[Ghostfolio](https://github.com/ghostfolio/ghostfolio),
[Firefly III](https://docs.firefly-iii.org/how-to/data-importer/import/gocardless/),
[Actual Budget](https://actualbudget.org/docs/advanced/bank-sync/),
[GnuCash](https://lists.gnucash.org/docs/C/gnucash-manual/tools-on-line-banking.html),
[Maybe](https://github.com/maybe-finance/maybe),
[FinTS](https://www.fints.org/de/hersteller/faq-produktregistrierung),
[GoCardless](https://bankaccountdata.gocardless.com/new-signups-disabled),
[Enable Banking](https://enablebanking.com/docs/faq),
[OP Financial Group](https://op-developer.fi/p/psd2-tpp-setup).
