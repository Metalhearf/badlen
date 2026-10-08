---
title: Architecture
description: 'The map of the codebase for whoever changes it: the NestJS modules and the adapters behind them, the Prisma data model, how a request is authenticated and throttled, how values and history are computed, and where a figure read on two sides is written down once.'
sidebar:
  order: 2
---

<!--
  This page is written in Markdown and has to stay that way: `.md`, never `.mdx`.

  `apps/api/src/common/cited-routes.test.ts` sweeps the whole `docs/` tree for the routes
  prose cites and checks each one against the controller decorators, and the filter it
  sweeps with is `/\.(ts|tsx|md)$/`. An `.mdx` page is outside it. Five routes are named
  below and all five are held against the decorators today; renaming this file would drop
  them out of that guard with nothing going red, which is the kind of loss that guard
  exists to prevent.

  Nothing on this page needs a component, so the extension costs nothing to keep.
-->

This page is for whoever is changing the code. It is the map: what each module owns, what
the database holds, how a request is authenticated, how a value is computed, and where a
figure read on more than one side is written down once. If you came here to use Badlen
rather than to change it, the [introduction](/docs/introduction/) is the page you want, and
[Contributing](/docs/contributing/) is the one next door if what you need is a checkout
that runs.

Badlen is a self-hosted personal wealth manager built as a pnpm monorepo: a NestJS API
(`apps/api`), a React web app (`apps/web`) and a shared package (`packages/shared`) holding domain
types, the canonical import schema and Decimal-based money, valuation and performance helpers.
Everything is scoped by `userId` in the database, so the mono-user app can become multi-user without
a rewrite. Amounts are stored as `Decimal`, never as floats, with EUR as the valuation base.

## Ports and adapters

The API is organized as one NestJS module per domain (accounts, transactions, budget, analytics,
insights, positions, categories, real-estate, fees, recommendations, profile, credentials, api-keys,
import, data-io, settings, admin and auth). External data providers are isolated behind adapters
under `apps/api/src/integrations`. Domain modules depend on those adapter services rather than on
provider SDKs directly, so a provider can be replaced without touching business logic. Shared
calculation logic (money arithmetic, valuation, performance, the loan instalment of
`packages/shared/src/loan.ts`) lives in `packages/shared` and is reused by several modules.

A figure read on more than one side lives there too, and only there, so the API and the web app can
never state it differently: `assumptions.ts` holds the ones the product chose (the projection's
growth rate, the equity real return, inflation, the withdrawal rate), each saying where it comes
from, the course passage anchoring it or that no source is claimed; `external-rules.ts` holds the
ones somebody else sets, the HCSF debt-service ceiling, with the text that set them and the day it
took effect. Those two files carry the rule for which of them a new figure belongs in; a figure with
a single reader stays beside that reader instead, with the same source and date.

## Request and authentication flow

Authentication uses Argon2 password hashing. On login the API issues a short-lived JWT access token
delivered as an HttpOnly cookie, plus an opaque refresh token whose SHA-256 hash is stored in the
database (`RefreshToken`, with a `userAgent` for the sessions list). Refresh tokens rotate on use
and can be revoked individually or in bulk (revoke other sessions). Access token lifetime and
refresh lifetime are configurable (`ACCESS_TOKEN_TTL`, `REFRESH_TOKEN_TTL_DAYS`).

The password policy is one object, `packages/shared/src/password.ts`, read by the API's DTOs and by
the three screens that draw a password field. Twelve characters at the shortest and two hundred at
the longest, no composition rule, no expiry, no security questions, every Unicode character accepted
and nothing trimmed; that file cites the NIST, ANSSI, CNIL and OWASP publications each figure comes
from and says what was rejected. The minimum applies only where a password is chosen, so accounts
created under an older rule keep signing in; the maximum applies everywhere one is read, including
the routes that only take it as proof, because without it the JSON body limit is the real bound and
Argon2 is handed whatever arrives.

A length bound cannot say that `motdepasse1234!` is worthless, so the three routes that let a
password be chosen also score it. `apps/api/src/auth/password-strength.ts` runs zxcvbn-ts in the
service, embedded and with no network call on any path, against the common and French dictionaries.
Below a score of 4 the password is refused, and the refusal names the longest non-bruteforce pattern
in it rather than saying "too weak", so the reader is told what to stop doing and nothing else: it
does not go on to recommend a way of choosing another one. NIST's requirement here is a blocklist of
known compromised passwords; the choice recorded in that file is the scoring option instead.

The score is not told who is asking, and nothing on the server refuses a password for resembling the
reader. Resemblance is a warning and nothing more: `passwordEchoes` in `@badlen/shared` is a plain
containment test the browser runs on every keystroke, and the three screens print one sentence under
the field when the password holds the username, the product's name or the year. Nothing on the
server reads it and no button waits on it.

Two-factor authentication is optional TOTP (otplib). The encrypted TOTP secret and one-time recovery
code hashes are stored on the `User`; login becomes a two-step flow when 2FA is enabled. A code is
spent when it is accepted: `User.totpLastStep` holds the time step of the last one taken and
anything at or below it is refused, so a code caught in flight cannot be replayed while it is still
on the reader's screen.

A global `JwtAuthGuard` protects every route by default; routes opt out with a `@Public()`
decorator. A global `ThrottlerGuard` runs first for a generous rate limit of 300 requests per
minute, counted per route per IP rather than across the whole API, suitable for self-hosting and
easy to tighten if exposed publicly. Two tighter tiers override it on the authentication routes: 10
per minute on the five that check a password, a TOTP code or a recovery code, and 10 per quarter of
an hour on sign-up and the two ends of a password reset. Which IP that is behind a reverse proxy is
the operator's declaration and not the header's word: `TRUSTED_PROXY_HOPS` counts the trusted proxies
in front, and `common/throttling.ts` says which address of the `X-Forwarded-For` chain it then reads
and what it does when the chain is shorter than declared. The session list under Settings then
Security asks that same reading for the address it records, because a visitor who could choose it
would be able to sign in wearing the owner's own address on the screen built to notice.
Two things are encrypted at rest
with AES-256-GCM, keyed by `SECRET_ENCRYPTION_KEY`: the TOTP secret of an account with 2FA
on, and the provider API keys a reader pastes in the settings screen. A crypto wallet
address is not one of them; it is public by construction and is stored in the clear.

## Data model

The Prisma schema (`apps/api/prisma/schema.prisma`) centers on the `User`, which owns every other
entity through cascading relations.

- **User**: credentials (`passwordHash`), `role` (`user` or `admin`), optional first and last name,
  the `investorProfile` questionnaire (JSON), the `isDemo` flag for the read-only demonstration
  account, the encrypted `totpSecret` with `totpEnabled`, `recoveryCodes` hashes and the
  `totpLastStep` watermark that makes a code single-use, and the single-use `resetTokenHash` with
  its expiry for password reset.
- **RefreshToken**: hashed rotating refresh tokens for sessions, with optional `userAgent`.
- **ApiKey**: scoped, revocable keys for the `/v1` surface, mostly read scopes but also the two
  write ones the MCP import tools need. Only the SHA-256 hash and a
  display prefix are stored, alongside `scopes`, `expiresAt`, `lastUsedAt` and `revokedAt`.
- **Account**: a financial account with a `type` (checking, savings, cto, pea, av, crypto_wallet,
  crowdlending, real_estate, loan, object, other), a `syncMode` (manual or connector), a
  `connectorMeta` carrying the chain and address of a wallet in the clear, `openedAt` (the date the
  count to a PEA's or an assurance-vie's tax maturity runs from, the thresholds themselves being
  `tax.ts`'s, below), `archivedAt` (closed accounts stay in history) and an optional account-level
  `costBasis`.
- **Asset**: a security or coin (`kind` of etf, fund, stock or crypto) with optional `isin`,
  `ticker` and `coingeckoId`, the fund ongoing charge (`ter`) and a lazily cached `composition`
  (sector weightings and top holdings) with its fetch timestamp.
- **Holding**: a position of an `Asset` inside an `Account`, with `quantity`, `costBasis` and
  cumulative `feesTotal`.
- **Trade**: a dated buy or sell lot (`side`, `quantity`, `unitPrice`, `amount`, `fee`), which
  drives per-line lot history and real quantity over time. It keeps `isin` and `securityName` so a
  fully sold line retains its identity after its `Asset` link is gone.
- **ManualBalance**: dated balance points for simple accounts (checking, savings), unique per
  account and date.
- **Transaction**: a signed cash-flow line (negative means money out) with `label`, optional `type`,
  `fee`, `tax`, a `categoryId` and a `dedupHash` that is unique per account (the deduplication key).
- **DeletedTransaction**: the gravestone of a line the reader deleted, one per `dedupHash` and per
  account. It is what keeps a later import from writing the line back; the row it names is gone, so
  it is a copy of the fingerprint rather than a foreign key.
- **Category** and **CategoryRule**: a per-user category tree, plus user-defined substring rules
  (matched accent-insensitive and case-insensitive) that run before the generic keyword ruleset.
  A category seeded from the default tree carries a `seedKey`, unique per reader, which is what
  the keyword ruleset and the non-expense exclusion name: the name is the reader's and they may
  rename it, so naming a category by its label made a rename produce a duplicate. The key is
  derived rather than declared (`adoptSeedKeys` works it out from a row's own name and from the
  shape of what hangs under it), so a category the reader built themselves is given one when what
  it carries says which branch of the tree it is, and a null key means nothing could identify the
  row rather than that the reader created it.
- **PriceHistory**: dated prices per asset and currency, unique per asset, date and currency.
- **NetWorthSnapshot**: a daily point of gross, liabilities and net worth with a JSON `breakdown`,
  unique per user and date; it powers the evolution charts.
- **Goal**: a named envelope the reader is saving toward, with a `targetAmount` and the accounts
  that fund it in `accountIds`. The safety cushion is one of these, `kind` of `cushion` and at
  most one per reader, whose target is the product of `monthlyExpenses` and `monthsCovered`
  rather than a figure of its own. An account funds at most one goal: linking it elsewhere
  detaches it, which is what keeps a euro from being counted under two targets. `GoalsService`
  enforces that on every write.
- **Credential**: a per-user provider key stored as `ciphertext`, `iv` and `authTag`. The settings
  screen offers one, Moralis, read back on a wallet sync. It offered CoinGecko and OpenFIGI too,
  and neither row was ever opened: the keys those two APIs actually receive come from
  `COINGECKO_DEMO_KEY` and `OPENFIGI_API_KEY` in the environment, so the fields promised a rate
  limit they could not raise. `CREDENTIAL_PROVIDERS` now refuses both names, while `list` and
  `remove` still take any name, so a row an older build stored is shown and can be deleted rather
  than dropped underneath its owner. A wallet address is not a credential and is not stored here:
  it sits in the clear on `Account.connectorMeta`.
- **CourseProgress** and **UserAchievement**: what the reader has read and answered in the course,
  and the dated unlocks of the progress tiers. A criterion derivable from the reader's own figures is
  re-evaluated on every read, so `UserAchievement` never becomes the source of truth for one: it
  dates the unlock, remembers whether the celebration was shown, and holds the facts only the browser
  knows (a theme picked, a simulator opened).
- **AppSetting**: a tiny key/value table for instance-wide settings an admin can change at runtime
  (currently whether registration is open and whether the demonstration account is offered), which
  is why each setting overrides its env default.

There is no staging area behind the import: nothing stages a file to be reviewed row by row before
it is committed, and nothing maps the columns of a bank CSV. The import that exists writes in one
step, `POST /v1/import` taking canonical transactions and storing them straight away, with
`POST /v1/import/reconcile` as a dry run that reports what would happen and keeps nothing.

## Valuation, snapshots and backfill

The valuation layer computes the EUR value of each account (holdings priced from `PriceHistory`,
manual balances taken as-is), then aggregates net worth (gross minus liabilities such as loans) and
allocation by asset, type or class, reusing the Decimal helpers from `packages/shared`.

A snapshots service writes a daily `NetWorthSnapshot` (a scheduled cron job, a run after each
mutation and an on-demand endpoint). Because real snapshots cannot be created retroactively, a
backfill step reconstructs history: it fetches historical prices (CoinGecko for crypto, Yahoo for
ETFs) and rebuilds past snapshots by valuing positions at historical prices, using the real dated
quantities from `Trade` where available. Backfill never overwrites real snapshots.

Where dated lots are _not_ available, and nothing in the product writes one, the rebuilt point values
the line at the quantity held **today**: the reconstructed stretch then says the reader has always
owned what they own now, and a line bought last month yields a net-worth curve reaching back to the
fund's inception. Every rebuilt point therefore records how many of its lines it had to assume
(`breakdown.quantities`), the same way a live point records the price freshness it rested on
(`breakdown.pricing`). `snapshot-pricing.ts` reads both back: `seriesGapOf` names the drawn points
taken while a price was missing, `seriesAssumptionOf` the drawn points that were never really held,
and every reader of the history states its answer on both axes (guarded in `snapshot-history.test.ts`).
A history made of dated manual balances is exact and carries no caveat.

### One currency, and what that costs

Nothing here converts money: there is no exchange-rate source. `VALUATION_CURRENCY` in
`common/valuation-currency.ts` names the one currency every total is expressed in, and every reader
of `PriceHistory` filters on it, so a close in dollars can never be summed into a euro total. Quotes
are stored in the currency the source stated, and `Asset.currency` records that currency the first
time a quote arrives, which is the only place it is known.

The consequence is that a security quoted elsewhere is a line no total can value, for good. It is
counted in `unpricedHoldings` like any other missing line, and the currency is named next to it:
each account and each pricing block carries `foreignCurrency`, each position row carries
`quoteCurrency`, and a refresh reports such a line under `foreignCurrency` rather than as refreshed.
An account declared in another currency is refused at creation, because its balances would otherwise
be added to the total one for one. `price-currency.test.ts` requires a written decision from every
file that touches a price row, and forbids filtering on a hard-coded currency string.

## Administration, demo and read-only paths

A user carries a `role`. `AdminGuard` gates `/api/admin` on `role === 'admin'`, and on boot the admin
module promotes the oldest non-demo account if no admin exists, so an existing single-user install
does not lock its owner out. The admin surface lists users with their activity (accounts,
transactions, live sessions, API keys, 2FA state) and toggles registration and demo mode through
`AppSetting`, which takes precedence over `REGISTRATION_ENABLED` and `DEMO_SEED_ENABLED`.

The demonstration account is a normal user flagged `isDemo`, seeded on boot when demo mode is on (a
no-op once it exists) with a synthetic multi-asset portfolio. Turning demo mode off from the admin
panel refuses the demo sign-in and stops the nightly re-anchor, but deletes nothing, so turning it
back on only re-anchors the existing data to today; turning it on with no account seeds one, which
takes a while.
`ReadOnlyGuard` rejects every mutating request from it, so a public demo can be handed a one-click
sign-in without exposing anything to change: the name, the password, the sessions, the second factor
and the preferences of the shared account stay as the seed left them. What passes is an allow list
of two routes, and it is a list of routes rather than a rule about verbs because what has to be
refused is a write and `POST` is only a guess at one: `POST /auth/logout`, so the visitor can sign
out, and `POST /data/export`, which reads the account's own rows and answers with them under an
optional passphrase the body keeps out of the URL. That second one writes nothing: its safe twin
`GET /data/export?scope=full` was never refused, and the one write behind it reads `isDemo` itself
and returns. Without it the visitor met a refusal on a screen offering them a file, and the
tier-4 milestone naming the export could never be earned. A route added under `/auth/` tomorrow is
refused to the demonstration until someone writes it on that list. The screenshots in the README
come from that account.

## Real estate, loans and fees

Real estate and loans are ordinary accounts with a dedicated sheet: `real-estate` stores the property
details and the loan terms, computes the amortization schedule (principal versus interest, payoff
date, equity built) and feeds valuation. Loans are liabilities, so net worth is gross minus their
balance.

What a loan OWES is the balance its reader stated, and never the balance the schedule implies: the
stated figure is a datum, the schedule is a model, and `real-estate` publishes the two under names
that cannot be mistaken for one another (`LoanRow.remainingBalance` against
`LoanSchedule.modelledBalance`). Both services read the same perimeter, archived accounts included,
because archiving is a shelf and not a settlement. The rule, the reason and the six reader gestures
that used to break it are in `real-estate.service.ts` and `who-answers-the-debt.test.ts`.

The fees module aggregates what has actually been paid (per-line `feesTotal`, plus `fee` and `tax` on
transactions) and combines it with each fund's ongoing charge to project the drag forward. Ongoing
charges are fetched from the price source when it publishes one, and are otherwise entered by hand;
they are informational, since a TER is already reflected in the fund's price.

What the platform itself takes (custody fees, account-keeping charges) is on a statement and on no
operation, so the reader declares it per account: `Account.platformFeeAnnual` and
`Account.platformFeePerOperation`, both null until they type one. No rate card of any bank or broker
is shipped, in a default or in a placeholder, because they differ per platform and get renegotiated.
The annual amount enters the twenty-year projection; the per-operation one is multiplied over the
operations on file and enters no forward figure, since nothing here knows a future cadence. Neither
enters what has been paid: a declared tariff is not a euro on file. An account nothing is declared
for is counted as unanswered and said to be, so a total the module cannot complete never reads as
complete.

The French tax treatment of a gain is declared once, in `packages/shared/src/tax.ts`: the social
levies, the income tax owed before an envelope's threshold, the income tax left once it is behind,
and the two thresholds themselves. It was written in thirteen places until 6 September 2026, eight of
them executable, and two of them already disagreed about a mature assurance-vie. Every reader of the
figures now goes through that table: the estimate on an account's own tab, the advice engine's
maturity card, and the wealth simulator's starting rates. One place is deliberately left literal: the
teaching material, `course.json` and `learn.json` in both locales, whose chapters explain what a rate
is and how it came to be what it is rather than computing anything. The line runs inside those files
rather than around them: the two glossary entries that recite the figures with no history around
them are pinned against the table by `apps/web/src/i18n/taxRates.test.ts`, so moving a rate without
moving them reddens a test, while the chapter bodies stay a residue edited by hand. The docblock at
the head of `tax.ts` argues that exception and is the note to read before moving a figure.

Those rates are a default and not a rule. Three nullable columns on the account (`taxSocialPct`,
`taxIncomePct`, `taxMaturedIncomePct`) override them one at a time, null meaning "the ordinary case"
and never "nothing owed", and the card that draws the estimate says which rates it applied. What is
deliberately not modelled is the rest of the regime: the date of each premium (the 2017 reform turns
on 27 September 2017 and on the payment, not on the contract), the household the annual allowance
depends on, and the total paid across every contract the reader holds anywhere. None of the three is
a fact this database holds, and guessing one would be a more elaborate way of being wrong.

## Recommendations and learning content

The recommendations module derives advice cards from the user's own aggregates (emergency fund,
concentration, cash share, fee level and so on). Nothing is fetched, nothing is stored: the rules run
on read.

The learning area (course, concepts and their vocabulary, investment pyramid) is entirely client-side content
living in the `course` and `learn` i18n namespaces, excluded from the eager locale glob and registered
from the lazily loaded Learn chunk so the login path stays small.

## Integrations

External providers are keyless where possible, with optional keys to raise rate limits.

- **BTC**: balances from mempool.space and blockstream.info (funded minus spent outputs).
- **ETH**: native balance from a public RPC, with optional Moralis for ERC-20 tokens.
- **ETF prices**: OpenFIGI resolves an ISIN to a Yahoo symbol (adding the exchange suffix, for
  example `.PA` for Euronext Paris), then Yahoo chart data provides the quote and history. Keyless,
  with an optional `OPENFIGI_API_KEY` from the environment and nowhere else.
- **Crypto prices**: CoinGecko provides EUR prices and recent history, with an optional
  `COINGECKO_DEMO_KEY` from the environment and nowhere else.
  Its free tier answers 365 days, so the backfill also walks Binance's daily EUR klines, paginated
  under a budget, for the stretch before that. Binance is never asked for today's price and is never
  the only source: when it does not answer, the backfill falls back to CoinGecko's year and names it
  as unavailable rather than returning a shorter curve without a word.

## Import pipeline

Nothing in the API reads a file. Import takes canonical transactions the caller has already
extracted, and the only surface that offers it is the scoped `/api/v1` below: `POST
/v1/import/reconcile` is a dry run that writes nothing and reports what a batch would do, `POST
/v1/import` writes it. Both validate the payload against the canonical schema (zod) from
`packages/shared` and flag the lines the account already holds; `reconcile` also names relabeled
near-duplicates and the questions a caller should put to the reader first. On commit, rows are
inserted with `createMany` and `skipDuplicates` against the unique `(accountId, dedupHash)`
constraint, so sending the same batch twice is safe, and a line the reader deleted after an earlier
import is held back by its gravestone rather than written again.

A line is named by `batchDedupKeys` (`packages/shared/src/canonical.ts`): its date, amount and
label, plus its rank among the identical lines of the same batch. The rank is what lets a statement
carrying the same operation twice on the same day keep both lines, which is an ordinary thing for a
statement to do; it lives in the fingerprint and never in the label, because the label is the
reader's ledger. The dry run and the commit call that one function on the same batch, so a caller
that reviews a batch before writing it reads back exactly what will be written. Callers do not get
to supply a fingerprint of their own.

Nothing here parses a CSV or extracts anything from a statement: the reading is the MCP client's
job. Your Claude client parses the statements on your own subscription and calls the two routes
above, so no key for it is configured in Badlen, and `ImportService` injects nothing but Prisma.

## The /v1 API

A scoped public surface lives under `/api/v1` (`apps/api/src/api-keys`). Requests authenticate with
an `ApiKey` bearer token instead of the session cookie: an `ApiKeyGuard` verifies the key, checks the
required `@Scopes` and bypasses the JWT guard. Reading covers net worth and the dashboard
(`dashboard:read`), accounts (`accounts:read`), insights (`insights:read`), transactions
(`transactions:read`), prices (`prices:read`), positions (`positions:read`) and analytics
(`analytics:read`); writing covers creating an account, setting a balance and adding a holding
(`accounts:write`) and importing transactions (`transactions:write`), which is what the MCP server in
`packages/mcp` calls. Keys are created in the settings UI, shown once, stored only as a SHA-256 hash,
and can carry an expiry and be revoked.

The surface itself is written down route by route in this site's
[REST API reference](/docs/automation/api-reference/) and its French twin: the verb, the path, the
scope a key must carry, the body accepted and the shape answered. Both are generated from the
controller by `pnpm api:reference` and regenerated by the API suite on every `pnpm test`, so they
are the one description of these routes that cannot fall behind them.

Every total this surface returns carries a `pricing` block saying how many lines it rests on and how
old the oldest price is, so a caller can tell an outage from a portfolio that shrank.

### Amounts on the wire

Send every amount and every quantity as a **decimal string** (`"1234.56"`, `"0.123456789012345678"`),
with a dot separator and no thousands separator. A string lands in its `Decimal` column exactly as
written. A JSON number is refused with a 400 that says why, and the refusal is the point: a number
has been through a double before the server ever reads it, so taking one would mean storing the
decimal that double really is, rounded to what the column keeps, with nothing on the way in saying
so. The digit counts the patterns hold a field to are the columns' own (two decimals for money,
eighteen for a held quantity, four for a rate), and they live in
`apps/api/src/common/decimal-input.ts`, one shape per column shape.

## Where the rest of this is written

This page is the map, and stops at the code. Two directions carry on from it. The rest of
this site runs what is described above: [Docker Compose](/docs/install/docker-compose/) and
[Configuration](/docs/install/configuration/) are the compose file and the environment it
reads, [Updating an instance](/docs/administration/updating/) moves to a new image without
losing the volume, and [Taking backups](/docs/administration/backups/) is the JSON export, the
`pg_dump` copy and what neither of them carries.
[.github/CONTRIBUTING.md](https://github.com/Metalhearf/badlen/blob/main/.github/CONTRIBUTING.md)
is for changing it: the local setup, the quality gate, and the migration rules that keep the
schema above from drifting from the database.
