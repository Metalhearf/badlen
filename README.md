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
also teaches: an eight chapter course, a glossary and a set of simulators sit next to your figures.
You host it yourself, so your financial data never leaves your server. The interface ships in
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
    <td width="50%"><img src="docs/screenshots/wealth.png" alt="Wealth" /><br /><sub><b>Wealth</b>: every account valued, editable, archivable</sub></td>
    <td width="50%"><img src="docs/screenshots/positions.png" alt="Positions" /><br /><sub><b>Positions</b>: holdings, gains, tax estimate, per-line history</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/screenshots/performance.png" alt="Performance" /><br /><sub><b>Performance</b>: IRR, TWR, volatility, Sharpe, world-index benchmark</sub></td>
    <td width="50%"><img src="docs/screenshots/evolution.png" alt="Evolution" /><br /><sub><b>Evolution</b>: stacked value, allocation drift, drawdown</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/screenshots/budget.png" alt="Budget" /><br /><sub><b>Budget</b>: cashflow Sankey, savings rate, recurring expenses</sub></td>
    <td width="50%"><img src="docs/screenshots/real-estate.png" alt="Real estate" /><br /><sub><b>Real estate</b>: property sheet, mortgage amortization, equity</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/screenshots/projections.png" alt="Projections" /><br /><sub><b>Projections</b>: FIRE progress, milestones, scenario cone</sub></td>
    <td width="50%"><img src="docs/screenshots/fees.png" alt="Fees" /><br /><sub><b>Fees</b>: what you paid, fund ongoing charges, 20 year drag</sub></td>
  </tr>
</table>

<details>
<summary><b>More screens</b>: add hub, transactions, categories, simulators, settings, mobile</summary>
<br />
<table>
  <tr>
    <td width="50%"><img src="docs/screenshots/add-hub.png" alt="Add hub" /><br /><sub><b>Add anything</b>: one hub, a form per asset category</sub></td>
    <td width="50%"><img src="docs/screenshots/transactions.png" alt="Transactions" /><br /><sub><b>Transactions</b>: CSV or AI import, dedup, categorization</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/screenshots/categories.png" alt="Categories" /><br /><sub><b>Categories</b>: spending breakdown, sub-categories, your own rules</sub></td>
    <td width="50%"><img src="docs/screenshots/tools.png" alt="Simulators" /><br /><sub><b>Simulators</b>: eight calculators, none of them touching your data</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/screenshots/preferences.png" alt="Settings" /><br /><sub><b>Settings</b>: theme, appearance, language, date format, window</sub></td>
    <td width="50%"><img src="docs/screenshots/progression.png" alt="Progress" /><br /><sub><b>Progress</b>: four tiers of things to try, none gated behind what you own</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/screenshots/mobile.png" alt="Mobile" /><br /><sub><b>Mobile</b>: responsive PWA with a sliding drawer</sub></td>
    <td width="50%"></td>
  </tr>
</table>
</details>

### Learn, next to your own figures

An eight chapter course on how wealth is built, measured and passed on: 48 sections, 238 numbered
teaching points, 96 multiple-choice questions to check yourself, a 60 entry glossary that underlines
its own terms inside the text, 11 concept cards and the savings pyramid. Progress is tracked per
section, and a section ticks itself off when its questions are right.

<div align="center">
  <img src="docs/screenshots/course.png" alt="Course index with progress per chapter" width="880" />
  <br /><br />
  <img src="docs/screenshots/course-reader.png" alt="A course chapter with its quiz rail" width="880" />
</div>

### Twelve themes, light and dark

<div align="center">
  <br />
  <img src="docs/screenshots/dashboard-split.png" alt="The overview shown in light and dark, split along the diagonal" width="880" />
  <br /><br />
  <sub>Every theme ships both appearances. Each tile below is split corner to corner: dark above
  the line, light below.</sub>
  <br /><br />
  <img src="docs/screenshots/theme-gallery.png" alt="The twelve themes, one tile each, split along the diagonal between the dark and the light appearance" width="880" />
</div>

Chart colours are not picked by eye. Every palette is measured for perceptual distance between
adjacent series, in normal vision and in the common colour vision deficiencies, so an allocation ring
stays readable whichever theme you run.

---

## Features

- **Overview & Wealth**: net and gross worth, evolution curve (24h to full reconstructed history),
  allocation by asset, type or class (donut or Mondrian), valued and editable accounts, per-line
  performance since acquisition, privacy mode that masks every euro amount while keeping percentages.
- **Positions, Evolution & Projections**: holdings with latent, realized and total gains, monthly
  securities versus cash series, allocation drift, drawdown, milestones reached and projected,
  performance metrics (IRR, time-weighted return, volatility, Sharpe), benchmark against a world
  index, forward projections with a scenario cone, FIRE progress and estimated taxation on sale.
- **Advice**: rules read your own portfolio and flag what stands out, from a thin emergency fund to a
  single line carrying most of the risk. Nothing is sold, and no score decides for you.
- **Fees**: what you have actually paid per account, the ongoing charge of each fund (fetched from the
  price source when it publishes one), and what that drag becomes over twenty years.
- **A hub to add anything**: a grid of asset-category tiles (accounts, PEA, life insurance, securities
  accounts, stocks and funds by ISIN, crypto, real estate, SCPI, crowdlending, loans, metals,
  collectibles), each routing to the right form.
- **Crypto, two ways**: on-chain BTC and ETH balances (mempool.space, blockstream, public RPC), or any
  coin by ticker priced via Yahoo (`SOL`, `ADA`, `XRP` and more) with real historical curves. The
  history behind those curves comes from Binance for the EUR pairs it lists, because CoinGecko's free
  tier stops at 365 days while Binance serves each pair from the day it opened: 2020-01-03 for BTC and
  ETH, later for pairs that opened later.
- **ETF & fund prices by ISIN**: OpenFIGI resolution then keyless Yahoo quotes, with cost basis, dated
  buy and sell lots, and latent gain.
- **Real estate & loans**: a detailed property sheet (surface, EPC, rooms, fees, amenities) plus full
  mortgage amortization (principal versus interest, payoff date, equity built). Loans count as
  liabilities, so net worth is gross minus debt.
- **Transactions, categories & budget**: a categorized ledger, CSV import with preview and
  deduplication, optional extraction from statements with your own Claude API key, deterministic
  keyword categorization plus your own substring rules, spending breakdown, and a cashflow Budget view
  (inflows, outflows, savings rate, Sankey, recurring expenses).
- **Learn**: the course, concepts, glossary and investment pyramid described above, in both languages.
- **Progress**: four tiers of things worth trying, from filling in an account to finishing the course.
  Nothing depends on what you own, nothing is ever locked behind them, and the demo shows them all.
- **Simulators**: compound interest, wealth projection net of inflation, property finance (monthly
  payment or borrowing capacity), monthly budget with an editable Sankey and PNG export, rule of 72,
  monetary erosion, savings goal.
- **Security & administration**: Argon2 plus JWT auth, TOTP two-factor with single-use recovery codes,
  password reset, session list and revocation, AES-256-GCM encrypted provider credentials, scoped
  read-only API keys, an admin surface (users, open or close registration), JSON export and import.
- **Read-only API and MCP**: a scoped `/api/v1` surface, and an [MCP server](packages/mcp) so Claude
  Code or Claude Desktop can read your figures and push the transactions it extracted from your
  statements, on your own subscription rather than with a key sitting on the server.

## Tech stack

A pnpm monorepo in TypeScript end to end.

| Layer      | Stack                                                                                 |
| ---------- | ------------------------------------------------------------------------------------- |
| **Web**    | React, Vite, Tailwind v4, Recharts, TanStack Query, React Router, react-i18next (PWA) |
| **API**    | NestJS, Prisma, PostgreSQL, ports/adapters modules                                    |
| **Shared** | Domain enums, canonical import schema (zod), money, valuation and performance helpers |

It deploys as a single application container: the API serves the compiled interface itself, so there
is one image, one process and one origin to put behind your reverse proxy.

Values are always in `Decimal`, EUR-based, never floats. Auth uses an HttpOnly access cookie plus a
rotating, hashed refresh token. Secrets are encrypted at rest.
See [docs/architecture.md](docs/architecture.md) for the module map, the data model and the request
flow.

## Quick start (self-host)

Requires Docker and Docker Compose.

```bash
git clone https://github.com/Metalhearf/badlen.git
cd badlen
cp .env.example .env
$EDITOR .env            # fill in the three secrets below
docker compose up -d --build
```

Three values in `.env` ship empty and have to be set before the first start; the stack refuses to
come up while any of them is missing:

| Variable                | What to put in it                                                |
| ----------------------- | ---------------------------------------------------------------- |
| `POSTGRES_PASSWORD`     | `openssl rand -hex 24`, letters and digits only (see below)      |
| `JWT_ACCESS_SECRET`     | `openssl rand -hex 32` (at least 16 characters)                  |
| `SECRET_ENCRYPTION_KEY` | `openssl rand -base64 32`, which must decode to exactly 32 bytes |

Two things about the database password. It is interpolated into the connection URL as written, so a
`/`, a `?` or a `#` in it makes that URL unparsable and the application never starts. And it is read
once and only once, when the database directory is created: changing it later locks the application
out of its own database instead of changing anything.

The first `up` builds the image and starts the two containers the stack is made of, `badlen-db` and
`badlen-app`. The application applies the pending migrations itself before it accepts a single
request, then serves the interface and its API from the same origin. The build takes a few minutes
the first time; each start after that answers in about fifteen seconds.

Then open **`http://localhost:8080`**. Change `WEB_PORT` if that port is taken, and keep `PUBLIC_URL`
pointing at the same address: it is the origin the password reset link is built from, so a stale one
sends you to a port that answers nothing. The port is published on every network interface by
default, so another device on your LAN reaches the instance straight away; set
`BIND_ADDRESS=127.0.0.1` to keep it on the machine instead.

The first screen is the login page. Create your account there: the very first account created
becomes the administrator. Once it exists, close sign-ups from **Settings → Administration**. That
toggle is stored in the database and, from the first time it is used, it wins over
`REGISTRATION_ENABLED` in `.env`: setting that variable to `false` afterwards leaves sign-ups open,
so the administration screen is the place to check. The same screen switches on the read-only
demonstration account with sample data, which is what the screenshots above show; `DEMO_SEED_ENABLED=true`
turns it on from the start instead.

There is no mail server, so **password reset** does not send anything: the link is written to the
application log, and you read it with `docker compose logs app | grep "reset link"`.

**Behind a reverse proxy.** Point your proxy at the published `WEB_PORT` and let it terminate HTTPS.
Two variables must then follow: `PUBLIC_URL` is the public address you serve the app on, and
`COOKIE_SECURE=true` marks the session cookie as HTTPS-only. Restart the stack after changing them.

### When it does not come up

The application container applies its migrations and then serves, and it takes itself down rather
than answer against a schema or a configuration it does not match. Docker restarts it, so a stack
that is misconfigured still looks alive: `docker compose ps` goes on reporting the app as `Up`, with
its health check `starting`, because the container never lives long enough to fail one. The status is
not the signal, the log is:

```bash
docker compose logs app | tail -30
```

Four lines account for most first starts:

| What the log says                                        | What it means                                                                                |
| -------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| `Invalid environment configuration:`                     | a variable is missing or malformed; the line under it names which one                        |
| `SECRET_ENCRYPTION_KEY: must be 32 bytes base64-encoded` | `openssl rand -hex 32` decodes to 48 bytes, not 32; that key wants `openssl rand -base64 32` |
| `P1013: The provided database string is invalid`         | `POSTGRES_PASSWORD` holds a `/`, a `?` or a `#`, which the connection URL reads as its own   |
| `P1000: Authentication failed against database server`   | `POSTGRES_PASSWORD` was changed after the first start; the database still holds the old one  |

Putting the old password back is the way out of that last one. Starting from an empty database
instead is `docker compose down -v`, which deletes everything it holds.

### Backing up

Two copies, and they answer different questions. A JSON export, from Settings -> Account, holds one
reader's data in a file you can read and re-import into any Badlen, including a newer one. A
`pg_dump` holds the whole database and puts a machine back exactly as it was. Take both.

The export takes an optional passphrase. Without one the file stays plain, readable and editable,
and carries no secret; with one it also carries your wallet addresses and provider keys, and the
whole file is encrypted. Losing that passphrase loses that backup, with no recourse.

[docs/backup.md](docs/backup.md) has the exact steps for each, what an export never carries (the
API keys, the import mapping profiles), and a drill for restoring into a throwaway instance so a
backup is something you have tested rather than something you have.

### Moving the database to a new PostgreSQL major

An ordinary update is `git pull && docker compose up -d --build`: the application applies its
own new migrations before it serves. When the `postgres` image changes major version, that is
not enough. PostgreSQL refuses to start on a data directory written by an earlier major, so the
data has to be dumped and reloaded. Since 18 the image also owns `/var/lib/postgresql` instead
of `data` inside it, and it refuses to start on a volume laid out the old way rather than
ignoring it, so a stack that has not been moved across fails visibly and changes nothing.

From a stack still running on the old major:

```bash
export PGPASSWORD=$(grep -m1 '^POSTGRES_PASSWORD=' .env | cut -d= -f2-)
docker compose stop app
docker run --rm --network badlen_default -e PGPASSWORD postgres:18-alpine \
  pg_dump -h badlen-db -U badlen -d badlen > badlen-dump.sql
grep -c 'PostgreSQL database dump complete' badlen-dump.sql   # must print 1
docker compose down
docker volume rm badlen_pgdata
docker compose up -d db
docker run --rm -i --network badlen_default -e PGPASSWORD postgres:18-alpine \
  psql -h badlen-db -U badlen -d badlen -v ON_ERROR_STOP=1 < badlen-dump.sql
docker compose up -d app
```

`badlen` is the `POSTGRES_USER` from `.env`, and the app is stopped first so nothing writes
during the dump. Both client containers run the new major on purpose: `pg_dump` should be at
least as new as the server the file is reloaded into, and the file it writes uses psql
meta-commands an older `psql` does not know. Once the volume is gone `badlen-dump.sql` is the
only copy of the old database, so keep it until you have logged in and seen your figures.

### Development

```bash
docker compose -f docker-compose.dev.yml up -d   # Postgres only
pnpm install
cp apps/api/.env.example apps/api/.env            # then fill its secrets; without it
                                                  # the next line stops on an empty URL
pnpm --filter @badlen/shared build
pnpm --filter @badlen/api exec prisma migrate dev
pnpm dev                                          # API on :3001, web on :5173
```

Quality gate: `pnpm -r lint && pnpm -r typecheck && pnpm -r test && pnpm -r build`. End-to-end tests
run separately, against a local instance: `pnpm --filter @badlen/web test:e2e`.
[CONTRIBUTING.md](CONTRIBUTING.md) has the details.

## Data & privacy

Self-hosted by design: your data lives in your PostgreSQL, nothing is sent to a third party except
the price and on-chain lookups you trigger and, if you configure a key for it, the statement
extraction you ask Claude to perform. Everything is scoped per user, exportable and importable as
JSON ([docs/backup.md](docs/backup.md)). A privacy toggle masks all amounts on screen.

The outside world it reaches, and what each one is for:

| Source                                     | What it answers                                                     | Key      |
| ------------------------------------------ | ------------------------------------------------------------------- | -------- |
| **Yahoo Finance**                          | quotes and history for shares, ETFs and funds, plus ongoing charges | none     |
| **CoinGecko**                              | today's crypto prices, and up to 365 days of history                | optional |
| **Binance**                                | daily crypto history in EUR, back to the day the pair opened        | none     |
| **OpenFIGI**                               | ISIN to ticker, so an ISIN can be quoted at all                     | optional |
| **mempool.space, blockstream, public RPC** | on-chain BTC and ETH balances                                       | none     |

Binance is there for one reason: depth. CoinGecko's free tier answers 365 days, which restarts every
curve a year ago, and Binance serves the whole EUR pair from the day it opened. It is used for the
history only, never for today's price, and never as the only source: a Binance that does not answer
falls back to CoinGecko's year, and the backfill's answer names it as unavailable rather than handing
back a shorter curve without a word.

> Some free price sources are unofficial endpoints; fine for personal self-hosting, review their
> terms before any other use.

Badlen computes and displays, it does not advise. The tax figures it estimates follow French rules
and are indicative.

## Contributing

Issues and pull requests are welcome. Start with [CONTRIBUTING.md](CONTRIBUTING.md) for the setup, the
repository layout and the conventions, and please read the [code of conduct](CODE_OF_CONDUCT.md).
Vulnerabilities go through [SECURITY.md](SECURITY.md), not through a public issue.

## License

[AGPL-3.0](LICENSE). If you run a modified version as a network service, you must share your source.
