# Contributing to Badlen

Thanks for your interest in Badlen, a self-hosted open-source personal wealth manager. This guide
covers how to set up the project locally, the repository layout, the quality gate and the
conventions we follow. The user interface is in French, but all code, comments and documentation are
written in English.

## Prerequisites

- **Node.js** 22 or newer (see the `engines` field in `package.json`).
- **pnpm** 11.3.0. The exact version is pinned in the `packageManager` field of `package.json`; if
  you use Corepack, run `corepack enable` and pnpm will match it automatically.
- **Docker** (with Compose) to run PostgreSQL locally.

## Local development setup

```bash
pnpm install                                          # install all workspace dependencies
docker compose -f docker-compose.dev.yml up -d        # Postgres on :5432 (+ Adminer on :8081)

cp apps/api/.env.example apps/api/.env                # then fill in the secrets (see the file)
pnpm --filter @badlen/api exec prisma migrate dev    # create the database schema

pnpm dev                                              # API on :3001, web on :5173
```

The web app on `:5173` proxies `/api` to the API on `:3001`. Generate the required secrets with
`openssl rand -hex 32` (the JWT secret) and `openssl rand -base64 32` (the `SECRET_ENCRYPTION_KEY`,
which must decode to 32 bytes). The API validates its environment at boot and fails fast with a
clear message if a variable is missing or invalid.

## Monorepo layout

This is a pnpm workspace with three packages.

- **`apps/api`**: the backend, built with NestJS, Prisma and PostgreSQL. It follows a ports and
  adapters structure, one module per domain (accounts, transactions, budget, analytics, insights,
  positions, categories, credentials, api-keys, import, auth and so on). External data providers
  live under `apps/api/src/integrations` (see below).
- **`apps/web`**: the frontend, built with React, Vite and Tailwind v4, with Recharts for charts and
  lucide for icons. It is a PWA. Translations live under `apps/web/src/i18n`.
- **`packages/shared`**: domain enums, the canonical import schema (zod) and Decimal-based money,
  valuation and performance helpers. It is consumed by the API through its compiled `dist` output
  and by the web app through a Vite alias to its `src` (for hot reload). Because the API imports the
  compiled output, `shared` must be built before the API or web typechecks or builds.

## Quality gate

Run the same checks the CI runs (`.github/workflows/ci.yml`):

```bash
pnpm -r lint
pnpm -r typecheck
pnpm -r test
pnpm -r build
```

A few ordering notes that mirror CI:

- Build `packages/shared` first (`pnpm --filter @badlen/shared build`), because the API and the web
  app depend on its compiled output.
- Run `pnpm --filter @badlen/api exec prisma generate` after installing (and after changing the
  schema), otherwise the Prisma client types are missing and the API build fails.

Formatting is handled by Prettier: `pnpm format` to write, `pnpm format:check` to verify.

## Database migrations

Prisma owns the schema (`apps/api/prisma/schema.prisma`). To create and apply a migration during
development:

```bash
pnpm --filter @badlen/api exec prisma migrate dev --name my_change
```

Commit the generated migration folder under `apps/api/prisma/migrations`. In production the stack
runs `prisma migrate deploy`, which is why `prisma` is a runtime dependency of the API and not a dev
dependency.

## Adding a translation

Locale files live under `apps/web/src/i18n/locales/<lang>/<namespace>.json` and are auto-registered
through a glob (`import.meta.glob('./locales/*/*.json')`) in `apps/web/src/i18n/index.ts`. There is
no central registry to edit.

- To add a namespace, drop a new JSON file into both `locales/fr` and `locales/en` (French is the
  source language and the fallback).
- To add a language, create a new `locales/<lang>` directory with the same namespace files. The two
  existing languages are French (`fr`, the default and fallback) and English (`en`). The current
  namespaces are `common`, `auth`, `settings`, `wealth`, `pages`, `analytics` and `tools`.

## Where integrations live

External data providers are isolated as adapters under `apps/api/src/integrations`:

- `btc.service.ts`: BTC balances via mempool.space and blockstream.info.
- `eth.service.ts`: native ETH via a public RPC, with optional Moralis for ERC-20 tokens.
- `openfigi.service.ts` and `etf-price.service.ts`: ISIN to ticker resolution then Yahoo quotes.
- `price.service.ts`: crypto prices in euros via CoinGecko.
- `ai-extract.service.ts`: optional transaction extraction using the user's own Claude API key.

Keep provider-specific logic in these adapters and depend on them from the domain modules, so a
provider can be swapped without touching business logic.

## Commit conventions

- Commits and pull requests are authored solely by the contributor. Do not add co-author trailers.
- Write concise, imperative commit subjects (for example, "Add cost basis to positions view").
- Keep prose in English. Avoid em dashes and en dashes; use commas, parentheses, semicolons or
  separate sentences instead.

## License

By contributing you agree that your contributions are licensed under the project's
[AGPL-3.0](./LICENSE) license.
