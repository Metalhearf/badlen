# Badlen

Self-hosted, open-source personal wealth manager (in the spirit of ). Badlen aggregates
your checking and savings accounts, brokerage accounts (CTO), tax-advantaged equity accounts (PEA),
life insurance (assurance-vie), ETFs, crypto, crowdlending, real estate and loans into a single
clean dashboard: net and gross worth (with liabilities subtracted from net worth), evolution over
time, allocation by asset, type or class, and per-line performance. The interface is available in
French and English.

Data entry is **declarative first** (manual entry plus CSV and PDF import), with a few free
automatic integrations: crypto balances from your BTC and ETH addresses, ETF prices by ISIN, and
crypto prices in euros. An optional AI layer (using your own Claude API key) can extract
transactions from statements. You host everything yourself, so your data stays with you.

## Features

- **Overview and Wealth**: net and gross worth, evolution curve (from 24h to the full history, with
  reconstructed history), allocation by asset, type or class (pie or Mondrian view), valued and
  editable accounts (add, edit, archive, delete), per-line performance since acquisition.
- **Positions, Evolution and Projections**: holdings by security with latent, realized and total
  gains, monthly securities and cash series, allocation drift, drawdown, milestones reached and
  projected, performance metrics (IRR, time-weighted return, volatility, Sharpe), a benchmark
  against a world index, and forward projections with a scenario cone.
- **Automatic crypto**: BTC balances (mempool.space and blockstream.info) and native ETH plus
  ERC-20 tokens (public RPC or optional Moralis), prices in euros (CoinGecko).
- **ETF prices by ISIN**: OpenFIGI resolution then Yahoo quotes (keyless), with cost basis and
  latent gain.
- **Transactions and categories**: CSV import (preview, deduplication), deterministic keyword
  categorization, spending breakdown. Optional AI import (your own Claude key) to extract
  transactions from statements.
- **Budget**: cashflow view of your checking and savings accounts (inflows, outflows, savings rate,
  Sankey diagram, breakdown by category, recurring expenses).
- **Insights**: latent gain and its SMIC equivalent, dominant asset class, largest expenses,
  cost of ownership, FIRE progress, estimated taxation on sale, and data completeness.
- **Tools**: static calculators including compound interest, wealth simulator (returns net of
  inflation), mortgage, monthly budget (editable Sankey diagram, PNG export), rule of 72, monetary
  erosion and savings goal.
- **Settings**: profile, password, TOTP 2FA with recovery codes, connected sessions and devices,
  encrypted API credentials, scoped read-only API keys, local preferences (light, dark or system
  theme, date format, default period), JSON export and import of your data.

## Tech stack

- **Monorepo** with pnpm: `apps/api`, `apps/web`, `packages/shared`.
- **API**: NestJS, Prisma and PostgreSQL. Argon2 auth with JWT access tokens in HttpOnly cookies and
  rotating refresh tokens, TOTP 2FA (otplib), secrets encrypted with AES-256-GCM, optional AI import
  via `@anthropic-ai/sdk`, global rate limiting.
- **Web**: React, Vite and PWA, Tailwind v4 with custom design tokens, Recharts, lucide icons.
- **Shared**: domain types, canonical import schema (zod), and Decimal-based wealth and performance
  calculations.

Everything is scoped by `userId` in the database. Amounts are stored as `Decimal`, never as floats,
with EUR as the valuation base.

## Getting started

Requirements: Node 22+, pnpm 11+, Docker.

```bash
pnpm install
docker compose -f docker-compose.dev.yml up -d       # Postgres (+ Adminer on :8081)

cp apps/api/.env.example apps/api/.env               # then set the secrets (see the file)
pnpm --filter @badlen/api exec prisma migrate dev   # create the schema

pnpm dev                                             # API on :3001, web on :5173
```

The web app (`:5173`) proxies `/api` to the API (`:3001`).

## Checks

```bash
pnpm -r lint
pnpm -r typecheck
pnpm -r test
pnpm -r build
```

## Self-hosting

```bash
cp .env.example .env      # set the secrets and the public URL
docker compose up -d --build
```

The `web` service (port `WEB_PORT`, 8080 by default) serves the app and proxies the API. Put your
own reverse proxy (Traefik, Caddy and similar) in front for HTTPS, and set `COOKIE_SECURE=true`.
Example Traefik labels are commented in `docker-compose.yml`. Set `REGISTRATION_ENABLED=false` to
close sign-ups once your own account exists.

## Data sources

Some free sources (Yahoo Finance via `yahoo-finance2`, French fund scrapers) rely on unofficial
endpoints that sit in a grey area with respect to their terms of service. This is acceptable for
personal self-hosted use, where each person runs the tool for their own portfolio. Do not
redistribute cached price data and do not turn this into a commercial SaaS.

There is no open banking (PSD2 covers payment accounts, not securities positions). An Enable Banking
connector is kept as a possible future option.

## License

[AGPL-3.0](./LICENSE).
