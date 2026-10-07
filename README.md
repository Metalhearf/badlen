<div align="center">

# Badlen

**Your digital nest egg.** A self-hosted, open-source personal wealth manager.

_Badlen_ comes from the French _bas-de-laine_, the wool sock where you stash your savings.

[![License: AGPL v3](https://img.shields.io/badge/License-AGPL_v3-1f6f53.svg)](LICENSE)
![Self-hosted](https://img.shields.io/badge/Self--hosted-000.svg)

<br />

<img src="docs/screenshots/dashboard.png" alt="Badlen overview" width="880" />

</div>

<br />

Badlen brings every account you own into one clean dashboard: checking and savings, PEA, life
insurance and securities accounts, ETFs and funds, crypto, real estate and mortgages, crowdlending,
metals and collectibles. It computes your net and gross worth, tracks its evolution and allocation
over time, measures real performance per position, and shows what your fees actually cost you. It
also teaches: an eight chapter course, illustrated concepts and a set of simulators sit next to your
figures.
You host it yourself, so your figures live in your own database and the only thing this server
sends out is the price and on-chain lookups you trigger. The interface ships in
**French and English**, in **twelve colour themes**, light and dark.

> **A note on where it comes from.** Badlen is built by a French user for their own wealth, so the
> tax and wrapper side of it is France-centric today: PEA, assurance-vie, livrets, PEL, French social
> levies, the 5 and 8 year tax marks. Those parts will read as foreign if you live elsewhere. The
> rest is not specific to France at all: accounts and balances, positions and cost basis, ETF and
> crypto prices, transactions, categories, budget, charts, performance metrics, advice, simulators
> and the course all work on any portfolio, in euros. Support for other jurisdictions is welcome as
> contributions rather than promised.

---

## Screenshots

<table>
  <tr>
    <td width="50%"><img src="docs/screenshots/wealth.png" alt="Accounts" /><br /><sub><b>Accounts</b>: your wealth by category, what each one weighs, a rail to reach them</sub></td>
    <td width="50%"><img src="docs/screenshots/positions.png" alt="Your lines" /><br /><sub><b>Your lines</b>: every holding across your accounts, its share, its gain and its trend</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/screenshots/performance.png" alt="Performance" /><br /><sub><b>Performance</b>: IRR, TWR, volatility, Sharpe, world-index benchmark</sub></td>
    <td width="50%"><img src="docs/screenshots/evolution.png" alt="Evolution" /><br /><sub><b>Evolution</b>: value history, allocation drift, largest drawdown</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/screenshots/budget.png" alt="Budget" /><br /><sub><b>Budget</b>: cashflow Sankey, what came in and what went out, savings rate</sub></td>
    <td width="50%"><img src="docs/screenshots/real-estate.png" alt="Real estate" /><br /><sub><b>Real estate</b>: property sheet, mortgage amortization, equity</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/screenshots/projections.png" alt="Projections" /><br /><sub><b>Projections</b>: FIRE number, progress towards it, the projection cone</sub></td>
    <td width="50%"><img src="docs/screenshots/fees.png" alt="Fees" /><br /><sub><b>Fees</b>: fund ongoing charges per line, and what twenty years of them cost</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/screenshots/account.png" alt="One account" /><br /><sub><b>One account</b>: the lines it holds, the tax they would cost today, the cash beside them</sub></td>
    <td width="50%"><img src="docs/screenshots/milestones.png" alt="Milestones" /><br /><sub><b>Milestones</b>: ten rungs read off the wealth of French households, dated as you pass them</sub></td>
  </tr>
</table>

<details>
<summary><b>More screens</b>: add hub, transactions, categories, simulators, settings, mobile, the course, the twelve themes</summary>
<br />
<table>
  <tr>
    <td width="50%"><img src="docs/screenshots/add-hub.png" alt="Add hub" /><br /><sub><b>Add anything</b>: one hub, an account to open, then a line to put in it</sub></td>
    <td width="50%"><img src="docs/screenshots/transactions.png" alt="Transactions" /><br /><sub><b>Transactions</b>: filters, a category per line, categorization in one click</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/screenshots/categories.png" alt="Categories" /><br /><sub><b>Categories</b>: a hundred of them with their subcategories, and your own keyword rules</sub></td>
    <td width="50%"><img src="docs/screenshots/tools.png" alt="Simulators" /><br /><sub><b>Simulators</b>: eight calculators, none of them touching your data</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/screenshots/preferences.png" alt="Settings" /><br /><sub><b>Settings</b>: theme, appearance, language, date format, window</sub></td>
    <td width="50%"><img src="docs/screenshots/progression.png" alt="Progress" /><br /><sub><b>Progress</b>: four tiers of things to try, none gated behind what you own</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/screenshots/mobile.png" alt="Mobile" /><br /><sub><b>Mobile</b>: responsive PWA with a sliding drawer</sub></td>
    <td width="50%"><img src="docs/screenshots/course.png" alt="Course" /><br /><sub><b>Course</b>: eight chapters, quizzes, progress per section</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/screenshots/course-reader.png" alt="Course reader" /><br /><sub><b>Reader</b>: a chapter with its quiz rail and underlined glossary</sub></td>
    <td width="50%"><img src="docs/screenshots/theme-gallery.png" alt="Themes" /><br /><sub><b>Themes</b>: twelve palettes, each split dark above, light below</sub></td>
  </tr>
</table>
</details>

<div align="center">
  <br />
  <img src="docs/screenshots/dashboard-split.png" alt="The overview shown in light and dark, split along the diagonal" width="880" />
  <br /><br />
  <sub>Twelve themes, every one of them in both appearances. Not picked by eye: every piece of text
  and every field border is measured against the colour actually painted behind it, on all
  twenty-four, against the WCAG AA floors.</sub>
</div>

---

## What it does

| Area                                 | What you get                                                                                                                                                                                                                                                                                                                                                                                                                               |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Overview & wealth**                | Net and gross worth, evolution curve from 24h to the full reconstructed history, allocation by asset, type or class (donut or Mondrian), accounts by category with a sheet each (valued, editable, archivable), per-line performance since acquisition, an estimate of what selling an account's lines would be taxed at its own envelope's rate (correctable per account), a privacy mode that masks every euro while keeping percentages |
| **Positions & performance**          | Holdings with latent, realized and total gains, IRR, time-weighted return, volatility, Sharpe, benchmark against a world index                                                                                                                                                                                                                                                                                                             |
| **Evolution & projections**          | Monthly securities versus cash, allocation drift, drawdown, milestones reached and projected, forward projections with a scenario cone, FIRE progress                                                                                                                                                                                                                                                                                      |
| **Advice**                           | Rules read your own portfolio and flag what stands out, from a thin emergency fund to a single line carrying most of the risk. Nothing is sold, and no score decides for you                                                                                                                                                                                                                                                               |
| **Fees**                             | What you actually paid per account, the ongoing charge of each fund when the price source publishes one, the custody and account-keeping fees you declare for each platform, and what that drag becomes over twenty years. No rate card is shipped: an account you have not declared anything for has unknown fees, and the page says so rather than showing a zero                                                                        |
| **A hub to add anything**            | Accounts, PEA, life insurance, securities accounts, stocks and funds by ISIN, crypto, real estate, SCPI, crowdlending, loans, metals, collectibles: a tile each, routing to the right form                                                                                                                                                                                                                                                 |
| **ETFs & funds by ISIN**             | OpenFIGI resolution then keyless Yahoo quotes, with cost basis, dated buy and sell lots, and latent gain                                                                                                                                                                                                                                                                                                                                   |
| **Crypto, two ways**                 | On-chain BTC and ETH balances, or any coin by ticker (`SOL`, `ADA`, `XRP` and more) with real historical curves back to the day the pair opened                                                                                                                                                                                                                                                                                            |
| **Real estate & loans**              | A detailed property sheet (surface, EPC, rooms, fees, amenities) and full mortgage amortization: principal versus interest, payoff date, equity built. Loans count as liabilities, so net worth is gross minus debt                                                                                                                                                                                                                        |
| **Transactions, categories, budget** | A categorized ledger, one-line entry and editing, statements ingested through the MCP server with a dry run that names duplicates before anything is written, keyword categorization plus your own rules, spending breakdown, cashflow view with a Sankey and recurring expenses                                                                                                                                                           |
| **Learn**                            | An eight chapter course on how wealth is built, measured and passed on: 48 sections, 238 teaching points, 96 questions, 16 concept cards carrying a 60 term vocabulary that underlines itself in the text, the savings pyramid                                                                                                                                                                                                             |
| **Progress**                         | Four tiers of things worth trying, from filling in an account to finishing the course. Nothing depends on what you own, nothing is locked behind them                                                                                                                                                                                                                                                                                      |
| **Simulators**                       | Compound interest, wealth projection net of inflation, a Monte Carlo draw of thousands of markets around that average, property finance, monthly budget with an editable Sankey and PNG export, rule of 72, monetary erosion, savings goal                                                                                                                                                                                                 |
| **Security & administration**        | Argon2 and JWT auth, a password policy of 12 characters and no composition rule that also refuses a guessable one and names the piece giving it away, TOTP two-factor with single-use recovery codes, password reset, session list and revocation, AES-256-GCM encrypted provider credentials, scoped revocable API keys, users and registration control, JSON export and import                                                           |
| **Scoped API & MCP**                 | A scoped `/api/v1` surface, and an [MCP server](packages/mcp) so Claude Code or Claude Desktop can read your figures and push the transactions it extracted from your statements                                                                                                                                                                                                                                                           |

## Your data stays yours

Self-hosted by design: your data lives in your PostgreSQL, and the only thing this server sends
anywhere is the price and on-chain lookups you trigger. It has no key for a language model and never
talks to one: when you ask Claude to read your statements, your own client reads them and pushes the
result back through the MCP tools, so what leaves your machine is what you handed your client.
Everything is scoped per user, exportable and importable as JSON
([Export your data](docs/src/content/docs/docs/settings-and-security/export-your-data.mdx)).
A privacy toggle masks all amounts on screen.

The outside world it reaches, and what each one is for:

| Source                                     | What it answers                                                     | Key      |
| ------------------------------------------ | ------------------------------------------------------------------- | -------- |
| **Yahoo Finance**                          | quotes and history for shares, ETFs and funds, plus ongoing charges | none     |
| **CoinGecko**                              | today's crypto prices, and up to 365 days of history                | env only |
| **Binance**                                | daily crypto history in EUR, back to the day the pair opened        | none     |
| **OpenFIGI**                               | ISIN to ticker, so an ISIN can be quoted at all                     | env only |
| **mempool.space, blockstream, public RPC** | on-chain BTC and ETH balances                                       | none     |

Binance is there for one reason: depth. CoinGecko's free tier answers 365 days, which restarts every
curve a year ago, and Binance serves the whole EUR pair from the day it opened. It is used for the
history only, never for today's price, and never as the only source: a Binance that does not answer
falls back to CoinGecko's year, and the backfill's answer names it as unavailable rather than handing
back a shorter curve without a word.

None of these is asked for in the interface, and none is needed: every source above answers a
self-hosted instance without a key. `COINGECKO_DEMO_KEY` and `OPENFIGI_API_KEY` are there for an
operator who already holds a free key and wants the higher rate limits; left empty, the requests
simply go out unauthenticated. When a source refuses one, the answer says the source was
unavailable rather than showing a wrong figure. The settings screen asks for one key only, the
Moralis one, which finds ERC-20 tokens on an Ethereum address and is read on every wallet sync.

> Some free price sources are unofficial endpoints; fine for personal self-hosting, review their
> terms before any other use.

Badlen computes and displays, it does not advise. The tax figures it estimates follow French rules
and are indicative.

## Accessibility

No conformance level is claimed here: not WCAG A, not AA, not AAA. Nobody who depends on a screen
reader, a switch or magnification has tried this app, and four automated measurements are not an
audit.

What is measured is narrower, and you can replay it: four tools in `tools/` walk every one of the
54 pages of a running instance and state facts. One run of them, on 16 August 2026:

| Command         | What it walks on every page                                                                                                                   | What that run reported                                          |
| --------------- | --------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------- |
| `pnpm contrast` | every piece of text, every field border and every meaningful icon, against the colour actually painted behind it, on all twenty-four palettes | nothing under the WCAG AA floors                                |
| `pnpm keyboard` | 2 753 stops reached with real `Tab` presses                                                                                                   | none without a focus indicator that changes pixels, and no trap |
| `pnpm a11y`     | 3 403 controls and images, read off the tree the browser hands to assistive technology                                                        | none without an accessible name                                 |
| `pnpm touch`    | 4 653 tap targets, on a phone and on a tablet                                                                                                 | none under the 44 px floor                                      |

One thing the contrast run states apart rather than counts: text that clears its own surface and
would not clear a colour its background image paints under it, which here is mostly the half-pixel
dots of the paper texture.

Those four read a page at rest. Run again with `OVERLAYS=1`, they press the controls of each page
and ask the same four questions inside the 21 distinct panels a click opens, dialogs and dropdowns
included; that run reported nothing either. `pnpm dialogs` opens those panels to ask whether focus
goes in, stays in, leaves by a key and comes back. [tools/README.md](./tools/README.md) has what
each one measures, what it leaves out, and the measurement errors each has already paid for.

What none of it covers: magnification to 400 % and reflow, cognitive load, error prevention, plain
language, and most of the criteria an audit reads. The app plays no audio and no video, so captions
and transcripts have no subject here.

If something does not work with your assistive technology, please open an
[issue](https://github.com/Metalhearf/badlen/issues). A defect somebody hits is worth more than a
clean report.

## Run it

Docker and Docker Compose, and three secrets to generate.

```bash
git clone https://github.com/Metalhearf/badlen.git
cd badlen
cp .env.example .env

openssl rand -hex 24        # paste after POSTGRES_PASSWORD=
openssl rand -hex 32        # paste after JWT_ACCESS_SECRET=
openssl rand -base64 32     # paste after SECRET_ENCRYPTION_KEY=

$EDITOR .env                # the three lines ship empty; fill them
docker compose up -d --build
```

Those three lines in `.env` are empty on purpose, and nothing generates them for you: a secret
shipped in an example file is a secret every installation shares. The stack refuses to start while
any of them is empty, and says which one and which command fills it.

| Variable                | What it is for                                                      |
| ----------------------- | ------------------------------------------------------------------- |
| `POSTGRES_PASSWORD`     | the database password, letters and digits only                      |
| `JWT_ACCESS_SECRET`     | signs the session token, at least 16 characters                     |
| `SECRET_ENCRYPTION_KEY` | encrypts your 2FA secret and provider keys, must decode to 32 bytes |

**Keep `SECRET_ENCRYPTION_KEY`.** It is the key your 2FA secret and your stored provider API keys
are encrypted with, and there is no second copy. Replacing it does not re-encrypt anything: it makes
what it protected unreadable, so 2FA stops accepting your codes and the provider keys are gone. Back
it up alongside the database, and treat it as something you generate once.

`docker compose up -d --build` takes a few minutes the first time, which is the image being built,
and seconds every time after, until a `git pull` changes the sources and it builds them again. It
also hands back a few seconds before the address answers: the
application applies its own migrations before it serves, so there is no separate schema step, and a
browser opened the instant the command returns finds nothing there yet.

Then open **`http://localhost:8080`** and create your account: the first one created becomes the
administrator.

The documentation site has the rest of it.
[Install](docs/src/content/docs/docs/install) is what the other variables do and running
behind a reverse proxy; [Administration](docs/src/content/docs/docs/administration) is
reading the log when the stack does not come up, backups and restores, and moving the
database to a new PostgreSQL major.

## Tech stack

A pnpm monorepo in TypeScript end to end.

| Layer      | Stack                                                                                 |
| ---------- | ------------------------------------------------------------------------------------- |
| **Web**    | React, Vite, Tailwind v4, Recharts, TanStack Query, React Router, react-i18next (PWA) |
| **API**    | NestJS, Prisma, PostgreSQL, ports/adapters modules                                    |
| **Shared** | Domain enums, canonical import schema (zod), money, valuation and performance helpers |

It deploys as a single application container: the API serves the compiled interface itself, so there
is one image, one process and one origin to put behind your reverse proxy. Values are always in
`Decimal`, EUR-based, never floats. Auth uses an HttpOnly access cookie plus a rotating, hashed
refresh token. Secrets are encrypted at rest. See [docs/architecture.md](docs/architecture.md) for
the module map, the data model and the request flow.

## Contributing

Issues and pull requests are welcome. [CONTRIBUTING.md](.github/CONTRIBUTING.md) has the local setup, the
repository layout, the quality gate and the conventions, and please read the
[code of conduct](.github/CODE_OF_CONDUCT.md). Vulnerabilities go through [SECURITY.md](.github/SECURITY.md), not
through a public issue.

The documentation site is in this repository too, under `docs/`: an Astro and Starlight site in
English and French, whose pages are the Markdown files under `docs/src/content/docs/`. The guide
above has how to run it, add a page and check it.

## License

[AGPL-3.0](LICENSE). If you run a modified version as a network service, you must share your source.
