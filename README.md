<div align="center">

<h1>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="packages/brand/logo/badlen-lockup-colour-on-dark-horizontal.svg" />
    <img src="packages/brand/logo/badlen-lockup-colour-on-light-horizontal.svg" alt="Badlen" width="260" />
  </picture>
</h1>

**Your whole estate, at a single glance.** A self-hosted, open-source personal wealth manager.

Every figure stays on the machine you installed it on, and the product teaches as much as
it measures.

_Badlen_ comes from the French _bas-de-laine_, the wool sock where you stash your savings.

[**Documentation**](https://docs.badlen.fr/introduction/) ·
[**Install it**](https://docs.badlen.fr/install/requirements/) ·
[**See the screens**](https://badlen.fr/#tour) ·
[**Try the demo**](https://demo.badlen.fr) ·
[**Report a bug**](https://github.com/Metalhearf/badlen/issues) ·
[**Ask a question**](https://github.com/Metalhearf/badlen/discussions)

[![License: AGPL v3](https://img.shields.io/badge/License-AGPL_v3-005bc2.svg)](LICENSE)
[![CI](https://github.com/Metalhearf/badlen/actions/workflows/ci.yml/badge.svg?branch=main&event=push)](https://github.com/Metalhearf/badlen/actions/workflows/ci.yml)
[![Latest release](https://img.shields.io/github/v/release/Metalhearf/badlen)](https://github.com/Metalhearf/badlen/releases)

<br />

<img src="docs/screenshots/dashboard.webp" alt="Badlen overview" width="880" />

</div>

<br />

Badlen brings every account you own into one clean dashboard: checking and savings, PEA, life
insurance and securities accounts, ETFs and funds, crypto, real estate and mortgages, crowdlending,
metals and collectibles. It computes your net and gross worth, tracks its evolution and allocation
over time, measures real performance per position, and shows what your fees actually cost you. It
also teaches: an eight chapter course, illustrated concepts and a set of simulators sit next to your
figures. The interface ships in **French and English**, in **twelve colour themes**, light and
dark.

> **A note on where it comes from.** Badlen is built by a French user for their own wealth, so the
> tax and wrapper side of it is France-centric today: PEA, assurance-vie, livrets, PEL, French social
> levies, the 5 and 8 year tax marks. Those parts will read as foreign if you live elsewhere. The
> rest is not specific to France at all: accounts and balances, positions and cost basis, ETF and
> crypto prices, transactions, categories, budget, charts, performance metrics, advice, simulators
> and the course all work on any portfolio, in euros. Support for other jurisdictions is welcome as
> contributions rather than promised.

## Screens

<table>
  <tr>
    <td width="50%"><img src="docs/screenshots/wealth.webp" alt="Wealth" /><br /><sub><b>Wealth</b>: your wealth by category, what each one weighs, a rail to reach them</sub></td>
    <td width="50%"><img src="docs/screenshots/performance.webp" alt="Performance" /><br /><sub><b>Performance</b>: IRR, TWR, volatility, Sharpe, world-index benchmark</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/screenshots/budget.webp" alt="Budget" /><br /><sub><b>Budget</b>: cashflow Sankey, what came in and what went out, savings rate</sub></td>
    <td width="50%"><img src="docs/screenshots/course.webp" alt="The course" /><br /><sub><b>Learn</b>: eight chapters, quizzes, progress per section, beside your own figures</sub></td>
  </tr>
  <tr>
    <td colspan="2"><img src="docs/screenshots/theme-slices.webp" alt="The overview in seven themes, left to right: Tokyo Night light, Solarized dark, Ayu light, Dracula dark, Gruvbox light, High Contrast dark, Origins light" /><br /><sub><b>Themes</b>: the same overview in seven of the twelve palettes, each in light or dark</sub></td>
  </tr>
</table>

The [gallery](https://docs.badlen.fr/screens/) shows every screen the menu opens, in
the menu's own order and in both languages, and the
[introduction](https://docs.badlen.fr/introduction/) walks them one section at a time.

## Your data stays yours

Self-hosted by design: your data lives in your PostgreSQL, and the only thing this server sends
anywhere is the price and on-chain lookups you trigger. It has no key for a language model and never
talks to one: an [MCP client](packages/mcp) of yours reads your statements and pushes the result
back through the MCP tools, so what leaves your machine is what you handed that client. Everything
is scoped per user, [exportable and importable as
JSON](https://docs.badlen.fr/settings-and-security/export-your-data/), and one toggle masks every
amount on screen.

The outside sources it reads answer a self-hosted instance with no account and no key; the two free
keys [Configuration](https://docs.badlen.fr/install/configuration/) lists are optional and only
raise the rate limits. [Limitations](https://docs.badlen.fr/how-it-works/limits/) names each source
and what it answers; some are unofficial endpoints, fine for personal self-hosting, worth a look at
their terms before any other use. Badlen computes and displays, it does not advise, and the tax
figures it estimates follow French rules and are indicative.

## Accessibility

Badlen claims no WCAG conformance level, whether A, AA or AAA. It has four tools in `tools/` that
walk all 54 pages of a running instance and state facts, and one page carrying what they measured,
on which day, and everything none of it covers:
[Accessibility](https://docs.badlen.fr/help/accessibility/).

## Run it

Docker and Docker Compose, and three secrets to generate. The application is the published image
`ghcr.io/metalhearf/badlen`, so nothing is cloned or built.

```bash
mkdir badlen && cd badlen
curl -fsSLO https://github.com/Metalhearf/badlen/raw/main/docker-compose.yml
curl -fsSL https://github.com/Metalhearf/badlen/raw/main/.env.example -o .env

openssl rand -hex 24        # paste after POSTGRES_PASSWORD=
openssl rand -hex 32        # paste after JWT_ACCESS_SECRET=
openssl rand -base64 32     # paste after SECRET_ENCRYPTION_KEY=

$EDITOR .env                # the three lines ship empty; fill them
docker compose up -d
```

Those three lines are empty on purpose, and nothing generates them for you: a secret shipped in an
example file is a secret every installation shares. The stack refuses to start while any of them is
empty, and says which one and which command fills it. Back `SECRET_ENCRYPTION_KEY` up with the
database and keep it: [restoring under another
key](https://docs.badlen.fr/administration/reload-dump/#under-another-key) is what a lost one costs.

Then open **`http://localhost:8080`** and create your account: the first one created becomes the
administrator.

The documentation site has the rest of it.
[Install](https://docs.badlen.fr/install/requirements/) is what the other variables do and running
behind a reverse proxy; [Administration](https://docs.badlen.fr/administration/users/) is reading
the log when the stack does not come up, backups and restores, and updating an instance.

## Tech stack

A pnpm monorepo in TypeScript end to end.

| Layer      | Stack                                                                                 |
| ---------- | ------------------------------------------------------------------------------------- |
| **Web**    | React, Vite, Tailwind v4, Recharts, TanStack Query, React Router, react-i18next (PWA) |
| **API**    | NestJS, Prisma, PostgreSQL, ports/adapters modules                                    |
| **Shared** | Domain enums, canonical import schema (zod), money, valuation and performance helpers |

It deploys as a single application container: the API serves the compiled interface itself, so there
is one image, one process and one origin to put behind your reverse proxy. Values are always in
`Decimal`, EUR-based, never floats; auth is an HttpOnly access cookie plus a rotating, hashed
refresh token; secrets are encrypted at rest. The
[architecture page](https://docs.badlen.fr/contributing/architecture/) has the module map, the data
model and the request flow.

## Contributing

Issues and pull requests are welcome, under a [contributor licence agreement](.github/CLA.md) you sign
once, with a comment on your first pull request. [CONTRIBUTING.md](.github/CONTRIBUTING.md) has the local setup, the
repository layout, the quality gate and the conventions, and please read the
[code of conduct](.github/CODE_OF_CONDUCT.md). Vulnerabilities go through [SECURITY.md](.github/SECURITY.md), not
through a public issue.

The project publishes three sites, all in this repository:

| Site          | Address                                  | Directory    |
| ------------- | ---------------------------------------- | ------------ |
| Front page    | [badlen.fr](https://badlen.fr)           | `site/`      |
| Documentation | [docs.badlen.fr](https://docs.badlen.fr) | `docs/`      |
| Demo          | [demo.badlen.fr](https://demo.badlen.fr) | `apps/demo/` |

The documentation is Astro and Starlight, its pages the Markdown files in both languages under
`docs/src/content/docs/`.

## License

Copyright (C) 2026 Metalhearf. Licensed under the [GNU AGPL-3.0-only](LICENSE): Badlen is open source, free to use, study, modify and
share. Anyone who distributes Badlen or offers it as an online service must publish their changes
under the same licence. For a different arrangement, write to
[license@badlen.fr](mailto:license@badlen.fr).

The coin logos in `apps/web/public/logos/crypto/` come from
[web3icons](https://github.com/0xa3k5/web3icons) under the MIT licence, kept beside them. They are
the trademarks of their owners, and Badlen's licence does not apply to them.
