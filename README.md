<div align="center">

# Badlen

**Your digital nest egg.** A self-hosted, open-source personal wealth manager.

*Badlen* comes from the French *bas-de-laine*, the wool sock where you stash your savings.

[![License: AGPL v3](https://img.shields.io/badge/License-AGPL_v3-1f6f53.svg)](LICENSE)
![TypeScript](https://img.shields.io/badge/TypeScript-3178c6.svg?logo=typescript&logoColor=white)
![React](https://img.shields.io/badge/React-149eca.svg?logo=react&logoColor=white)
![NestJS](https://img.shields.io/badge/NestJS-e0234e.svg?logo=nestjs&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-336791.svg?logo=postgresql&logoColor=white)
![Self-hosted](https://img.shields.io/badge/Self--hosted-000.svg)

<br />

<img src="docs/screenshots/dashboard.png" alt="Badlen dashboard" width="880" />

</div>

<br />

Badlen brings every account you own into one clean dashboard: checking and savings, PEA, life
insurance and securities accounts, ETFs and funds, crypto, real estate and mortgages, crowdlending
and more. It computes your net and gross worth, tracks its evolution and allocation over time, and
measures real performance per position. You host it yourself, so your financial data never leaves
your server. The interface is available in **French and English**, light and dark.

---

## Screenshots

<table>
  <tr>
    <td width="50%"><img src="docs/screenshots/positions.png" alt="Positions" /><br /><sub><b>Positions</b>: holdings, gains, tax estimate, per-line history</sub></td>
    <td width="50%"><img src="docs/screenshots/performance.png" alt="Performance" /><br /><sub><b>Performance</b>: IRR, TWR, volatility, Sharpe, world-index benchmark</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/screenshots/budget.png" alt="Budget" /><br /><sub><b>Budget</b>: cashflow Sankey, savings rate, recurring expenses</sub></td>
    <td width="50%"><img src="docs/screenshots/immobilier.png" alt="Real estate" /><br /><sub><b>Real estate</b>: property sheet, mortgage amortization, equity</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/screenshots/projections.png" alt="Projections" /><br /><sub><b>Projections</b>: FIRE progress, milestones, scenario cone</sub></td>
    <td width="50%"><img src="docs/screenshots/add-hub.png" alt="Add hub" /><br /><sub><b>Add anything</b>: one hub, a form per asset category</sub></td>
  </tr>
</table>

<div align="center">
  <br />
  <b>Light and dark, out of the box</b><br /><br />
  <img src="docs/screenshots/dashboard-split.png" alt="Light and dark themes shown side by side, split along the diagonal" width="880" />
  <br /><br />
  <b>Six built-in themes, light and dark</b><br />
  <sub>Badlen, Minimal, Tokyo Night, Catppuccin, Dracula, Nord. Each ships a light and a dark variant.</sub><br /><br />
  <img src="docs/screenshots/themes.png" alt="Gallery of the six built-in color themes" width="880" />
</div>

---

## Features

- **Overview & Wealth**: net and gross worth, evolution curve (24h to full reconstructed history),
  allocation by asset, type or class (donut or Mondrian), valued and editable accounts, per-line
  performance since acquisition, privacy mode that masks every euro amount while keeping percentages.
- **Positions, Evolution & Projections**: holdings with latent/realized/total gains, monthly
  securities-vs-cash series, allocation drift, drawdown, milestones reached and projected,
  performance metrics (IRR, time-weighted return, volatility, Sharpe), benchmark against a world
  index, forward projections with a scenario cone, FIRE progress and estimated taxation on sale.
- **A hub to add anything**: a grid of asset-category tiles (accounts, PEA/AV/CTO, stocks & funds
  by ISIN, crypto, real estate, SCPI, crowdlending, loans), each routing to the right form.
- **Crypto, two ways**: on-chain BTC/ETH balances (mempool.space, blockstream, public RPC), or any
  coin by ticker priced via Yahoo (`SOL`, `ADA`, `XRP` and more) with real historical curves.
- **ETF & fund prices by ISIN**: OpenFIGI resolution then keyless Yahoo quotes, with cost basis
  and latent gain.
- **Real estate & loans**: a detailed property sheet (surface, EPC, rooms, fees, amenities) plus full
  mortgage amortization (principal vs interest, payoff date, equity built).
- **Transactions, categories & budget**: a categorized ledger, deterministic keyword
  categorization, spending breakdown, and a cashflow Budget view (inflows/outflows, savings rate,
  Sankey, recurring expenses).
- **Simulators**: compound interest, wealth projection net of inflation, mortgage, monthly budget
  (editable Sankey, PNG export), rule of 72, monetary erosion, savings goal.
- **Security & settings**: Argon2 + JWT auth, TOTP 2FA with recovery codes, session management,
  AES-256-GCM encrypted API credentials, scoped read-only API keys, JSON export/import.

## Tech stack

A pnpm monorepo in TypeScript end to end.

| Layer | Stack |
|-------|-------|
| **Web** | React, Vite, Tailwind v4, Recharts, TanStack Query, React Router, react-i18next (PWA) |
| **API** | NestJS, Prisma, PostgreSQL, ports/adapters modules |
| **Shared** | Domain enums, canonical import schema (zod), money/perf/valuation utils (Decimal, never float) |

Values are always in `Decimal`, EUR-based. Auth uses an HttpOnly access cookie plus a rotating,
hashed refresh token. Secrets are encrypted at rest.

## Quick start (self-host)

Requires Docker and Docker Compose.

```bash
git clone https://github.com/Metalhearf/badlen.git
cd badlen
cp .env.example .env   # set POSTGRES_PASSWORD, JWT/refresh/crypto secrets
docker compose up -d --build
```

The web app is served on the configured port; the API applies migrations on start. Registration can
be closed for a single-user install via `REGISTRATION_ENABLED=false`.

### Development

```bash
docker compose -f docker-compose.dev.yml up -d   # Postgres (+ Adminer) only
pnpm install
pnpm --filter @badlen/shared build
pnpm --filter @badlen/api exec prisma migrate dev
pnpm dev                                          # API on :3001, web on :5173
```

Quality gate: `pnpm -r lint && pnpm -r typecheck && pnpm -r test && pnpm -r build`.

## Data & privacy

Self-hosted by design: your data lives in your PostgreSQL, nothing is sent to a third party except
the price/on-chain lookups you trigger (Yahoo, CoinGecko, mempool.space, OpenFIGI). Everything is
scoped per user, exportable and importable as JSON. A privacy toggle masks all amounts on screen.

> Some free price sources are unofficial endpoints; fine for personal self-hosting, review their
> terms before any other use.

## License

[AGPL-3.0](LICENSE). If you run a modified version as a network service, you must share your source.
