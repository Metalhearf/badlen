# Contributing to Badlen

Thanks for your interest in Badlen, a self-hosted, open-source personal wealth manager. This guide
covers how to set up the project locally, the repository layout, the quality gate and the
conventions we follow. The interface ships in French and English; all code, comments and
documentation are written in English, and French is the source language for the interface strings.

Please also read the [code of conduct](https://github.com/Metalhearf/badlen/blob/main/.github/CODE_OF_CONDUCT.md). A security problem goes through
[SECURITY.md](https://github.com/Metalhearf/badlen/blob/main/.github/SECURITY.md) rather than a public issue.

The issue tracker takes reproducible defects and feature requests; a question, a problem you cannot
name yet and help getting an installation up go to
[Discussions](https://github.com/Metalhearf/badlen/discussions).

## Prerequisites

- **Node.js** 22.12.0 or newer (the `engines` field in `package.json`). Not an earlier release of
  the same major: the NestJS packages are native ESM called from CommonJS, and
  `require(esm)` is only unflagged from that one. CI and the production image both run `node:24-alpine`.
- **pnpm** 12.30.1. The exact version is pinned in the `packageManager` field of `package.json`; if
  you use Corepack, run `corepack enable` and pnpm will match it automatically.
- **Docker** (with Compose) to run PostgreSQL locally.

## Local development setup

```bash
pnpm install                                          # install all workspace dependencies
docker compose -f docker-compose.dev.yml up -d        # Postgres on :5432, project `badlen-dev`

cp apps/api/.env.example apps/api/.env                # then fill in the secrets (see the file);
                                                      # without it the next line stops on an empty URL
pnpm --filter @badlen/shared build                    # the API and the web app read its dist output
pnpm --filter @badlen/api prisma:deploy               # create the database schema

pnpm dev                                              # API on :3001, web on :5173
```

That stack is its own compose project, `badlen-dev`, separate from the `badlen` the self-hosted
stack runs under, so the two are up at the same time without replacing each other's database. Its
volume is named `badlen_pgdata-dev` explicitly rather than after the project, so a database that
predates that project name is picked up where it already is: nothing to migrate, and
`prisma:deploy` above is the schema step on a fresh clone only. A volume written before the
rename makes compose say it `already exists but was created for project "badlen"` on every `up`.
It is attaching to it, which is the point; the line is noise and the data is the one it names.

The web app on `:5173` proxies `/api` to the API on `:3001`. A second instance (a parallel branch, a
screenshot run) can move off that pair with `WEB_PORT` and `API_TARGET`, for example
`WEB_PORT=5180 API_TARGET=http://localhost:3010 pnpm --filter @badlen/web dev`, and off `:5432` with
`DEV_DB_PORT` on the compose line above. That port is published on `127.0.0.1` alone; set
`DEV_DB_BIND` if something off the machine has to reach the database. Generate the required secrets with
`openssl rand -hex 32` (the JWT secret) and `openssl rand -base64 32` (the `SECRET_ENCRYPTION_KEY`,
which must decode to 32 bytes). The API validates its environment at boot and fails fast with a
clear message if a variable is missing or invalid.

## Monorepo layout

This is a pnpm workspace with eight packages.

- **`apps/api`**: the backend, built with NestJS, Prisma and PostgreSQL. It follows a ports and
  adapters structure, one module per domain (accounts, transactions, budget, analytics, insights,
  positions, categories, real-estate, fees, recommendations, credentials, api-keys, import, data-io,
  admin, auth and so on). External data providers live under `apps/api/src/integrations` (see below).
  `demo/` seeds the demonstration account, for the demo and the e2e suite.
- **`apps/web`**: the frontend, built with React, Vite and Tailwind v4, with Recharts for charts and
  lucide for icons. It is a PWA. Translations live under `apps/web/src/i18n`.
- **`packages/shared`**: domain enums, the canonical import schema (zod) and Decimal-based money,
  valuation and performance helpers. It is consumed by the API through its compiled `dist` output
  and by the web app through a Vite alias to its `src` (for hot reload). Because the API imports the
  compiled output, `shared` must be built before the API or web typechecks or builds.
- **`packages/mcp`**: a standalone MCP server bridging a Claude client to the scoped `/api/v1`
  surface. It is not part of the app runtime; see its own [README](https://github.com/Metalhearf/badlen/blob/main/packages/mcp/README.md).
- **`apps/demo`**: the in-browser demonstration published at demo.badlen.fr, the web app and the API
  bundled to run in a page; see its own [README](https://github.com/Metalhearf/badlen/blob/main/apps/demo/README.md).
- **`docs`**: the documentation site at docs.badlen.fr, built with Astro and Starlight, in English
  and French. Its pages are Markdown under `docs/src/content/docs/`. It reads no database and calls
  no API, so a checkout is all it needs (see below).
- **`site`**: the front page at badlen.fr, in Astro alone: the home page, the privacy page, the
  press kit and the error pages, in both languages.
- **`packages/brand`**: what the two sites share so they look like one: the logo files, the colour
  tokens, the fonts, the colour switch, the audience counter and its opt-out, the link preview.

`tools/` sits beside those eight and is not a package: it holds things you run against a live
instance when you want to know something. They need a server that is up and take minutes, so none
of them is part of `pnpm test`, and each has a script at the root:

- `pnpm responsive` walks every page at several widths and reports what overflows, what is drawn
  outside its card and what text is clipped;
- `pnpm contrast` measures every piece of text and every field border against the colour actually
  painted behind it, once per palette, which is twelve skins in two appearances;
- `pnpm a11y` reports the tab stops that announce nothing and the controls with no accessible name,
  read off the browser's own accessibility tree rather than computed by hand;
- `pnpm touch` measures the region a finger can land on for every tappable thing, on a phone and on
  a tablet, against the 36 px floor;
- `pnpm keyboard` walks each route with real `Tab` presses and reports the stops with no visible
  focus, the ones drawn where nobody can see them, and the walks that cannot get out;
- `pnpm privacy` walks every page with the amounts switch armed and reports what is still drawn
  as a euro amount, which is the only proof the switch keeps its promise;
- `pnpm dialogs` is the only one that opens anything: it presses controls until an overlay appears
  and asks whether focus goes in, stays in, can leave by a key, and comes back;
- `pnpm password-screens` photographs the three screens where a password is chosen,
  `pnpm password-refusal` photographs a refused one, and `pnpm password-legacy-check` proves in a
  browser that the minimum length never reaches the sign-in field, so no account created under an
  older rule is locked out.

`contrast`, `a11y`, `touch` and `keyboard` measure a page nobody has touched, which is why
`dialogs` exists; those same four take `OVERLAYS=1` (`pnpm a11y:overlays` and its siblings) to ask
their own questions inside what a click opens. Each states facts and never a verdict, and nothing
there fails a build.
[tools/README.md](https://github.com/Metalhearf/badlen/blob/main/tools/README.md) has what each one measures, its variables, how to read its
report, and the measurement errors each has already paid for. They drive a browser, which on a
machine without the Chromium system libraries means the Playwright image; that file carries the
`docker run` line.

Only those four sweeps are in regular use. The rest of the list above answered one question each,
during the work that wrote them, and is run again only when that question comes back: those keep
their script and their recipe, one line each in a table in that README and the full recipe in
[tools/ARCHIVE.md](https://github.com/Metalhearf/badlen/blob/main/tools/ARCHIVE.md).

## Quality gate

One command runs the gate, and it is the same one the `CI / Quality gate` job runs
(`.github/workflows/ci.yml`):

```bash
pnpm check
```

It is seven steps: `pnpm format:check`, `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build`,
`pnpm knip` and `pnpm licenses:check`, in that order, stopping at the first one that fails and ending on
`check failed at: pnpm <step>`. The list lives in that one script: reciting it by hand is how
`format:check` once got left out, and since it is first, nothing behind it ran either.

A few notes on what those steps are:

- `pnpm lint` and not `pnpm -r lint`: `-r` walks the workspace packages and `tools/` is not one of
  them, so the root script runs the recursive lint and then `eslint tools`. A file under `tools/`
  is linted there and nowhere else.
- `packages/shared` builds itself at the head of its own `typecheck` and `test`, and `-r` runs it
  before the two packages that depend on it, so those two steps refresh its `dist` on their
  own. It is a build artifact and nothing else keeps it honest: a rebase or a branch switch moves
  `packages/shared/src` and leaves yesterday's `dist` behind it, and the API then reads the package
  through a `.d.ts` missing every export written since. Nothing in the failure names a stale build:
  it shows as a typecheck denying a name that is plainly in `domain.ts`, a suite throwing
  `is not a function` out of a helper that exists, and `pnpm api:reference:check` reporting that the
  REST API reference drifted from a field it describes correctly. Run
  `pnpm --filter @badlen/shared build` yourself before anything that is not one of those two
  steps: `pnpm api:reference`, `pnpm knip`, a single `vitest` invocation inside a package.
- The Prisma contract is generated, not committed: Prisma 8 emits it from `schema.prisma` into
  `apps/api/src/prisma/contract.json` and `contract.d.ts`, and the API's `postinstall` writes it, so
  `pnpm install` is enough on a fresh clone. After editing `schema.prisma`, run
  `pnpm --filter @badlen/api contract:emit` yourself, or the client still describes the previous
  schema.

Formatting is handled by Prettier, except the documentation site's `.mdx` pages, which
[tools/format-mdx.mjs](https://github.com/Metalhearf/badlen/blob/main/tools/format-mdx.mjs) formats
with the MDX 3 chain the site is built with. `pnpm format` runs both, and `pnpm check` verifies
them first of all. The whole tree is formatted, so run the writer before you push.

`pnpm check` does not cover everything CI runs. The `*.live.test.ts` files need a real
PostgreSQL and guard themselves with `describe.skipIf(!LIVE_DB_URL)`, so `pnpm -r test` reports them
as skipped and says nothing further. CI runs them in the `CI / Live database` job of
`.github/workflows/ci.yml`, on a push to `main` or a pull request that touches the API, the shared
package or the dependency setup, not on every push. That job asserts test by test that none of them
was skipped rather than reading the report.

Run them yourself before pushing anything that touches the API, with a free port of your own:

```sh
PG_PORT=55613 pnpm live
```

That is [`tools/live-suites.mjs`](https://github.com/Metalhearf/badlen/blob/main/tools/README.md#live-suitesmjs--the-live-suites-the-way-ci-runs-them),
and it is the `CI / Live database` job step for step: a
postgres container of its own, one server and three databases, the file list found on disk, and the
roundtrip file invoked twice because its two phases cannot share a database. It removes the
container when it is done. It takes about a minute, against a push and a wait. Each suite's own
header also names a container and a command for running that one file alone.

One more thing the seven commands do cover, and that is worth knowing before it fails on you: the
documentation site's REST API reference is generated, not written. Both language versions of it are
pages of the site (`docs/src/content/docs/automation/api-reference.md` and its French twin),
and `apps/api/src/api-keys/public-api-reference.test.ts` re-runs the generator on every `pnpm test`
and fails on any difference, so a route added to `PublicApiController` (or a DTO field, a
validator, a scope) reddens the API suite until they are rewritten:

```sh
pnpm api:reference          # write the reference page, in both languages
pnpm api:reference:check    # what the suite does, on its own
```

It needs no server and no database; it builds the TypeScript program of `apps/api` and reads it.
[tools/README.md](https://github.com/Metalhearf/badlen/blob/main/tools/README.md#api-referencemjs--the-reference-for-the-surface-a-key-opens)
says where each half of that file comes from, and what makes the generator stop rather than guess.

Nothing you have to arrange to open a pull request from a fork: the two jobs that boot the app
generate a throwaway `JWT_ACCESS_SECRET` and `SECRET_ENCRYPTION_KEY` for each run, and read no
repository secret.

End-to-end tests (Playwright) are not part of the gate, because they need a running instance with
data. Their sources are: `apps/web/e2e` is linted by `pnpm -r lint` and typed by `pnpm -r typecheck`
like any other directory, the latter through `apps/web/tsconfig.e2e.json`, which is a project of its
own because this runner's ambient types are not vite's or vitest's; the reason is written in the
file. Whether the suite passes is a nightly question; whether it is still sound is answered on every
push.

They drive a local dev server against the seeded demonstration account:

```bash
pnpm --filter @badlen/web test:e2e
```

CI does not run the whole suite on every push. It runs when it matters instead:

- on a `v*` tag, so cutting a release exercises the whole thing;
- from the Actions tab (`workflow_dispatch`), against any branch;
- on a pull request labelled `e2e`, which is the one to reach for when a change touches the
  interface and you want the proof before it lands;
- every night at 03:17 UTC, when `main` moved since the last night that passed, which is the only one
  of the four nobody has to remember. The other three each need somebody to act, and `main` needs
  none of them, which is how this suite came to rot unseen on the branch every change lands on. A red
  night opens an issue, or adds to the one still open. Any label on a pull request starts a full run,
  so a label never leaves a skipped run as the latest result on a commit.

`CI / Production image` (the container built and walked in a browser for its security policy) runs on
every push to `main`, on a pull request whose diff reaches what the image copies, and on the same four
occasions. It runs twice, on an `amd64` runner and on an `arm64` one, so the image is built and
started natively on both architectures a release publishes.

`CI / Accessibility` is the one spec that does run on every change: `a11y.spec.ts`, axe on every page,
against the API and the seeded demonstration account. It runs on a pull request or a push to `main`
whose diff reaches the web app, the API, the shared or brand package or the dependency setup, on a tag
and from the Actions tab. The full run leaves it out, since this job has already audited every change
that could break it. It does not block a merge yet: `CI / All checks passed` does not read it.

The conditional jobs (`CI / Live database`, `CI / Static demo`, `CI / Docs touch targets`) run when a
plain `git diff` reaches what they check; the rules are in the `CI / Changes` job. `CI / All checks
passed` reads every result, counts a skipped job as fine and fails on a failed or cancelled one: it is,
with `CLA / Signature`, what a pull request must pass to merge.

Why `Quality gate` sits the schedule out is written beside it in `.github/workflows/ci.yml`, where you
would go to change it. The figures are not repeated here.

No test in this suite is switched off, and none should be. One that has become wrong is
rewritten to walk what replaced the screen it walked; it is never made to pass again by
weakening what it asserts.

Run them locally, with the command above, for anything in between.

Four spec files carry tests that need a real account, and they skip themselves unless you point them
at one with `E2E_USER` and `E2E_PASSWORD`: the three write paths (`accounts`, `transactions`,
`totals`) and the password sign-in in `auth`. Everything else only reads, on the demonstration
account the API seeds when `DEMO_SEED_ENABLED=true`.

They use the system Chromium (`/usr/bin/chromium`), so there is no browser download. Set
`CHROMIUM_PATH` to another binary where that path holds nothing, which is what CI does with the
browser `playwright install` fetched.

The suite follows `WEB_PORT` like the dev server does, so a second instance is testable without
stopping the first: `WEB_PORT=5180 API_TARGET=http://localhost:3010 pnpm --filter @badlen/web test:e2e`
drives that instance and nothing else. Nothing in the specs names a port; assertions on the app
origin are relative and Playwright resolves them against the configured base URL. Set
`E2E_BASE_URL` instead when the stack is not on localhost.

## How it ships

One image, built from `Dockerfile.api`, serves both halves of the app: the API, and the compiled SPA
copied to `/app/public` and served by `apps/api/src/static/spa.ts`. `docker-compose.yml` runs two
services, `db` and `app`, and publishes `app` on `WEB_PORT`. It pins the compose project name, so an
installer gets `badlen-db-1` and `badlen-app-1` whatever the directory is called. Neither service
pins a `container_name`: that name belongs to the daemon rather than to the project, so one pinned
there is a name no second stack on the machine can take.

Serving the interface from the API, rather than from a web server of its own, is what keeps the app
to one container, one image and one origin: no proxy hop, and a session cookie that needs no CORS
arrangement. It costs about eighty lines in `spa.ts`, which documents the two invariants they have to
hold (`/api` is never answered with the app shell, the service worker is never cached);
`spa.test.ts` checks them over real HTTP.

Development is unaffected: no `public/` directory sits next to the API's `dist/`, so `resolveWebRoot`
finds nothing and static serving stays off. Vite owns `:5173` and proxies `/api` to `:3001`, which is
also what the Playwright suite drives. To exercise the production path locally, build the web app and
point the API at it: `pnpm --filter @badlen/web build` then
`WEB_DIST=../web/dist pnpm --filter @badlen/api dev` (the path is relative to `apps/api`, where the
script runs), and read the whole app off `:3001`.

Responses are compressed by the `compression` middleware, in `main.ts`, ahead of everything else, so
it covers the SPA chunks and the API's JSON alike: the whole build goes from 2.6 MB to 1.3 MB on the
wire, and `/api/transactions` on the demo account from 44 kB to 3 kB. It compresses per request,
which costs CPU: measured on the 545 kB main chunk, gzip on the fly serves about 170 requests per
second against about 800 uncompressed. That is far above what a self-hosted instance asks of it,
especially with `/assets/` marked immutable so a returning visitor refetches nothing, but it is the
reason to reach for build-time Brotli if this ever becomes the bottleneck.

## Cutting a release

The version an installation reports is the single line in `VERSION`, at the root of the repository.
It is committed rather than stamped at build time, because `.dockerignore` keeps `.git` out of the
build context and somebody unpacking a source archive has no history to ask either: `git rev-parse`
answers nothing in both cases. Both halves of the app read that one file. `apps/web/vite.config.ts`
compiles it into the app shell, which is what Settings > About shows; `apps/api/src/version` serves
it at `GET /version`, which is what a browser left open across an update compares itself against.

The format is asserted too, by `apps/api/src/version/version.test.ts`: one line, semantic versioning,
optionally with a pre-release suffix. That test runs on every commit, so a `VERSION` file emptied or
filled with a sentence fails the gate rather than the About screen.

The maintainer cuts each release from `main`, through a pull request like any other change, since
`main` takes only a commit whose checks passed. In this order:

1. Check that the latest `CI` run on `main` passed, the nightly one included, which runs the whole
   end-to-end suite.
2. Open a pull request titled `chore: release 0.2.0` that sets the number, with no `-dev` suffix,
   and merge it once its checks pass. Its commit on `main` is the release. The same pull request
   writes the release's What's new entry, in `apps/web/src/i18n/locales/fr/whatsNew.json` first
   and then `en/whatsNew.json` (see below); a test refuses a `VERSION` with no suffix and no
   entry in both languages.

   ```bash
   git switch -c release-0.2.0 origin/main
   printf '0.2.0\n' > VERSION
   git commit -am 'chore: release 0.2.0'
   git push -u origin release-0.2.0
   ```

3. Tag that commit and push the tag:

   ```bash
   git fetch origin
   git tag v0.2.0 origin/main   # the release commit, if nothing merged after it
   git push origin v0.2.0
   ```

4. Watch the tag's run. A `v*` tag runs the whole of CI, and `CI / Quality gate` refuses a tag
   whose name does not match `VERSION`. Once every check has passed, `Push image` and
   `Publish image` publish the image as `ghcr.io/metalhearf/badlen`: each architecture is built
   on a runner of its own and pushed as `0.2.0-amd64` and `0.2.0-arm64`, then one tag, `0.2.0`,
   names both, and so does `latest` unless the version carries a pre-release suffix. The image's
   labels link the package to this repository, fill its page and name the version and the commit.
   `Publish image` then signs a build provenance attestation for that multi-arch index with GitHub
   artifact attestations and pushes it to the registry; it is the only job allowed to write
   attestations or request an identity token. `Release` comes last and publishes the GitHub release
   with its notes and two files, marked as a pre-release when the version carries a suffix.
5. The package is public and cannot go back to private.
6. Open a pull request titled `chore: start 0.3.0` that puts `main` back on a pre-release number,
   `0.3.0-dev`, so nothing built afterwards claims to be the release. Between two releases `main`
   says `0.3.0-dev`, an instance built from it says so too, and nobody reads it as 0.2.0.

### The What's new entry

Each final release has one entry in `locales/fr/whatsNew.json` and in `locales/en/whatsNew.json`
under `apps/web/src/i18n`, newest first: its date, a summary of 90 characters at most (the card
in the menu shows it on three lines), and three to six highlights. The French is written first,
says `vous`, names screens as the app does ([docs/TRANSLATION.md](https://github.com/Metalhearf/badlen/blob/main/docs/TRANSLATION.md))
and says what changes for the person using the app: no commit wording, no dependencies. Write it from
the `feat` and `fix` commits since the previous release, keeping what someone using Badlen would notice.
A pre-release carries no entry. The text is loaded after the first screen, so it costs the boot
bundle nothing, and the reader's account keeps the version it last opened (`whatsNewSeen`).

### The notes a release is published with

`tools/release-notes.mjs` writes them from the commit types (see
[Commit conventions](#commit-conventions)): the English What's new entry first, as `## Highlights`,
then the breaking changes, a `!` after the type or a
`BREAKING CHANGE:` footer, whose text is quoted; then `feat`, `fix` and `perf`. Every other type
stays out. A final release lists everything since the previous final one, its pre-releases
included, and a pre-release everything since the tag before it. The first release lists nothing,
since most of the commits before it carry no type. Each one opens with a line saying what Badlen is,
linking the demo and the documentation. After the list come the install commands, the update
commands with the backup first, and the `gh attestation verify` line that checks the image, then the
comparison with the previous tag.

The release carries two files: `docker-compose.yml` with the image pinned to the release's version,
and `.env.example` as `example.env`, since GitHub renames an asset whose name starts with a dot. Its
`BADLEN_VERSION` is pinned too, because the `.env` a reader copies from it wins over the compose
default. Both are written by the `Release` job from the files at the tagged commit.

`node tools/release-notes.mjs v0.2.0` prints them for any tag that exists locally, and the `Release`
job prints them in its log. They can be edited on the release page once it is published.

### When a tag's run fails

Before `Push image`, nothing is published. Delete the tag on GitHub and locally
(`git push origin :refs/tags/v0.2.0`, then `git tag -d v0.2.0`), merge the fix through a pull
request, and tag the commit it writes on `main`: `VERSION` still says `0.2.0` there.

If `Publish image` failed, even at the attestation step after `0.2.0` and `latest` moved, the image
is out but unsigned and no release page exists yet: re-run the failed job from the run's page, and
`Release` follows.

If `Release` alone failed, the image is already out under the tag. Re-run the failed job from the
run's page; if the job itself is wrong, publish the release by hand with what it runs, files included:

```bash
node tools/release-notes.mjs v0.2.0 > notes.md
mkdir assets
sed 's/BADLEN_VERSION:-latest/BADLEN_VERSION:-0.2.0/' docker-compose.yml > assets/docker-compose.yml
sed 's/^BADLEN_VERSION=.*/BADLEN_VERSION=0.2.0/' .env.example > assets/example.env
gh release create v0.2.0 --verify-tag --title 'Badlen 0.2.0' --notes-file notes.md --latest \
  assets/docker-compose.yml assets/example.env
```

## Database migrations

The schema is `apps/api/prisma/schema.prisma`, in Prisma 8's schema language. The API's client is
typed and driven by the contract Prisma 8 emits from that file (`apps/api/prisma.config.ts`,
`src/prisma/db.ts`), and the migrations under `apps/api/migrations` are planned from the same
contract. The tables were first built by Prisma 7, so the schema writes out the types, index
names and foreign key rules that Prisma 7 chose where Prisma 8's defaults differ; its header says
which. To plan a migration after editing the schema, and to apply it to a development database:

```bash
pnpm --filter @badlen/api prisma:migrate --name my_change
pnpm --filter @badlen/api prisma:deploy
pnpm --filter @badlen/api contract:emit
```

Commit the generated package under `apps/api/migrations`. Once applied, a migration is never edited,
comments included: the engine records each migration's hash in the database and refuses a changed one.
The CLI's connection comes from `DATABASE_URL` in the environment (`prisma:deploy`); the running API
opens its own connection from `DATABASE_URL` in `src/prisma/prisma.module.ts`.

In production the application applies its own migrations: the runtime image's `CMD` runs
`node dist/migrate.js` and starts the server only if it exits zero (`Dockerfile.api`). A migration
that fails therefore takes the container down rather than answering requests against a schema it does
not match; Docker restarts it, it fails the same way, and the published port never serves. Finding an
up-to-date database costs one connection and one query, so an ordinary `up` pays nothing for it.

### Why the image migrates without the CLI

`src/prisma/migrator.ts` calls the migration engine that ships with the client's toolchain
(`@prisma/orm-postgres/control`), and the image carries it instead of the `prisma` CLI. The CLI cannot
be carried alone: its entry point loads Prisma Studio's data layer on the first line it runs, and
Studio brings a charting stack, a WebAssembly database for local development and a
functional-programming runtime. Deploying the API with `prisma` as a `dependency` put all of it in the
image: 245 MB of packages, for a command that reads one table and writes a few rows.

`prisma` stays a devDependency, where `prisma:migrate`, `prisma:deploy` and `contract:emit` run, and
nothing in the runtime image loads it. `src/prisma/migrator.live.test.ts` runs the CLI into one empty
database and the migrator into another and compares every column, index and constraint, then checks
that the CLI verifies what the migrator built, and that a database built before the migrations were
squashed is adopted without a schema change.

### The baseline migration

`migrations/app/<timestamp>_baseline` is the whole schema in one package. The Prisma 7 history
was replaced by this one on 2026-12-24. Generate it from an empty contract, never by hand:
`prisma migration plan --from @empty --name baseline`.

A database built by the replaced Prisma 7 history is adopted, not rebuilt: the engine applies the
baseline, every operation's postcheck already holds, and only its own bookkeeping is written. A database
with no history at all is built from the baseline. Before the first start on an existing instance, take a
`pg_dump` as `docs/src/content/docs/administration/backups.md` describes.

## Adding a translation

Locale files live under `apps/web/src/i18n/locales/<lang>/<namespace>.json`. A language is one
chunk, not one file per namespace: `locales/<lang>/index.ts` globs its own directory eagerly and
gathers the namespaces into a single module, and `i18n/localeBundles.ts` imports that module
dynamically, so a reader downloads the language they read and not the other one.

- To add a namespace, drop a new JSON file into both `locales/fr` and `locales/en` (French is the
  source language and the fallback). The per-language glob picks it up; there is no registry to edit
  for this. The current namespaces are `common`, `auth`, `settings`, `profile`, `wealth`,
  `realEstate`, `fees`, `goals`, `pages`, `analytics`, `progress`, `tools`, `advice`, `learn` and
  `course`.
- To add a language there is: three places declare one, and the two shipped are French (`fr`, the
  default and fallback) and English (`en`). Create `locales/<lang>` with the same namespace files
  and its own `index.ts` alongside them, add the language to `LOCALES` in
  `packages/shared/src/locale.ts` with its BCP 47 tag (the API composes sentences of its own and
  reads the same list), and add a line to the `loaders` map in `i18n/localeBundles.ts`. That map is
  written out rather than globbed on purpose: a glob costs the browser a second round trip before it
  learns which chunk to fetch.
- Both language files must carry the same keys. A key present on one side only is a bug.
- `learn` and `course` are the exception: they hold the course text and the vocabulary, hundreds of
  kilobytes that only the Learn area reads, so `locales/<lang>/index.ts` excludes them and
  `i18n/courseBundles.ts` fetches and registers them when the Learn area is opened. Keep them out of
  the initial bundle.

## The three sites

The project publishes three sites, each a Cloudflare project of its own built from this repository:

| Address        | Directory   | Package        | Cloudflare project |
| -------------- | ----------- | -------------- | ------------------ |
| badlen.fr      | `site/`     | `@badlen/site` | `badlen-site`      |
| docs.badlen.fr | `docs/`     | `@badlen/docs` | `badlen-docs`      |
| demo.badlen.fr | `apps/demo` | `@badlen/demo` | `badlen-demo`      |

The front page and the documentation look like one site because they share `packages/brand`
(`@badlen/brand`) rather than copies of it: the logo files under `packages/brand/logo/` (the
front page serves them at `/brand/` through a link in `site/public/`), the colour tokens, the two
fonts, the colour switch, the opt-out of the audience counter and the link preview, which only the
front page's build draws. Each site counts its visits under its own Umami site. The colour choice is
stored under the same key on both, but two origins do not share storage, so each remembers its own.
The old documentation addresses, `badlen.fr/docs/*` and `badlen.fr/fr/docs/*`, are sent on to
docs.badlen.fr by `site/public/_redirects`.

Each is published by Cloudflare's own build on a push to `main`. The settings, set once in the
dashboard under **Settings → Build**:

| Project       | Root directory | Build command         | Deploy command        |
| ------------- | -------------- | --------------------- | --------------------- |
| `badlen-site` | `site`         | `pnpm run build`      | `npx wrangler deploy` |
| `badlen-docs` | `docs`         | `pnpm run build`      | `npx wrangler deploy` |
| `badlen-demo` | `apps/demo`    | `pnpm run build:demo` | `npx wrangler deploy` |

and the build watch paths, so a push rebuilds only the sites whose inputs changed. They list what
each build reads, outside its own directory included:

- `badlen-site`: include `site/*`, `packages/brand/*`, `docs/showcase/*`, `docs/src/gallery.ts`,
  `apps/web/src/index.css`, `apps/web/src/theme/skins.ts`, `package.json`, `pnpm-lock.yaml`,
  `pnpm-workspace.yaml`; exclude nothing. The front page draws its panels in the application's
  palettes, hangs two screenshots of the documentation's set, and its press kit offers four more
  with the gallery's descriptions.
- `badlen-docs`: include `docs/*`, `packages/brand/*`, `package.json`, `docker-compose.yml`,
  `pnpm-lock.yaml`, `pnpm-workspace.yaml`; exclude `docs/screenshots/*` and `docs/TRANSLATION.md`,
  which the build never reads. Two pages quote the Node and pnpm versions of the root
  `package.json`, and one prints `docker-compose.yml` whole.
- `badlen-demo`: include `apps/demo/*`, `apps/web/*`, `apps/api/*`, `packages/shared/*`,
  `package.json`, `pnpm-lock.yaml`, `pnpm-workspace.yaml`, `tsconfig.base.json`, `VERSION`; exclude
  `apps/web/e2e/*`, `*.test.ts`, `*.test.tsx` and `*.md`.

The rest of this section is about the documentation, the only part of the repository that is
written as prose in two languages.

## The documentation site

`docs/` is the package `@badlen/docs`: the site a reader is sent to for everything the README does
not answer, written in this repository beside the code it describes. It is an
[Astro](https://astro.build) site built with [Starlight](https://starlight.astro.build).

```bash
pnpm --filter @badlen/docs dev       # the site on :4321, or the next free port if it is taken
pnpm --filter @badlen/docs build     # the whole site into docs/dist, which is what CI builds
pnpm --filter @badlen/docs preview   # serve what the build wrote, after a build
```

The front page takes the same three commands with `@badlen/site`, into `site/dist`.

Nothing has to be up for any of them: the site reads no database and calls no API, so `pnpm install`
and a checkout are the whole setup. `pnpm dev` at the root brings it up too, beside the API and the
web app, since that script runs the `dev` of every package that has one. The dev server itself runs
in the background and prints the address it took, so the terminal comes back;
`pnpm --filter @badlen/docs exec astro dev stop` ends it, and the same line with `status` in place
of `stop` says whether one is already running.

### Where the pages are

`docs/src/content/docs/` is the collection, served from the root of docs.badlen.fr: English at
`/...`, French under `docs/src/content/docs/fr/` at `/fr/...`, the locale segment first. The two
roots, `/` and `/fr/`, hold no page and lead to the introduction.

### Adding a page

A page is one Markdown file carrying a `title` in its frontmatter, which Starlight requires, and a
`description`, which every page here has; drop it into the section directory it belongs to. Use
`.mdx` when it draws Starlight components such as `<Aside>` or `<Steps>`, `.md` otherwise. Its
address is its path inside the collection, so `help/faq.md` answers at `/help/faq/`.

What happens then depends on the section, and the sidebar in `docs/astro.config.mjs` is where to
look:

- eight of the ten sections are autogenerated from their directory, and the new file appears on its
  own, ordered among its siblings by `sidebar.order` in the frontmatter;
- two are written out, `Start here` and `Administration`, because each carries a group inside it. A
  page added to one of those is invisible until its path is listed in that section's `items`, and
  the frontmatter order is read by nobody there.

A slug in that sidebar naming a page that does not exist stops the build, which is the error you
want. A link in the prose to an address that does not exist does not: nothing validates those, so
links between pages are worth clicking once in `pnpm --filter @badlen/docs dev`. They are absolute
and carry the language, `/...` from an English page and `/fr/...` from a French one. A link to the
front page or the demo is a full address, `https://badlen.fr/...` or `https://demo.badlen.fr`.

### The two languages

English is the master and French derives from it: a page is written or corrected in English first,
and its French counterpart is caught up afterwards. The twin lives at the same path under `fr/`, so
`help/faq.md` has `fr/help/faq.md` beside it, and keeps the English address with the
locale segment in front.

A translation does not invent its vocabulary. The product's interface is already French, and
[docs/TRANSLATION.md](https://github.com/Metalhearf/badlen/blob/main/docs/TRANSLATION.md) carries
the terms it uses, the file and key each was read from, and the writing rules French prose follows
here. Read it before translating a page. It is the authority on the words, and this guide does not
repeat what it says.

```sh
pnpm translations          # which French pages are late, missing, or about a page that is gone
pnpm translations:check    # the same report, exit 1 when anything is late
```

That is a report and never part of the gate, deliberately: a gate would go red on the commit that
improves an English page, which is the commit that has done nothing wrong.
[tools/translation-status.mjs](https://github.com/Metalhearf/badlen/blob/main/tools/translation-status.mjs)
says what it compares and which errors that proxy makes.

### Checking a change to the site

`pnpm --filter @badlen/docs build` is the one that matters, and the gate already runs it: `pnpm -r`
walks this package like the others, so `pnpm -r build` builds the site, and the front page with it.
The three other recursive commands pass both by, since neither carries a `lint`, `typecheck` or
`test` script. Beside the
build, `pnpm format:check` covers every page, the `.md` ones through Prettier and the `.mdx` ones
through `tools/format-mdx.mjs`, and `pnpm translations` reports the French side.

## Where integrations live

External data providers are isolated as adapters under `apps/api/src/integrations`:

- `btc.service.ts`: BTC balances via mempool.space and blockstream.info.
- `eth.service.ts`: native ETH via a public RPC, with optional Moralis for ERC-20 tokens.
- `openfigi.service.ts` and `etf-price.service.ts`: ISIN to ticker resolution then Yahoo quotes.
- `price.service.ts`: crypto prices in euros via CoinGecko, plus the long daily EUR history the
  backfill walks out of Binance klines when CoinGecko's free year is not enough.
- `etf-composition.service.ts`: what a fund holds, for the exposure breakdown.
- `http.ts`: the shared fetch wrapper every adapter above goes through.

There is no adapter for a language model, and `ai-extract.service.ts` is not one to bring back: the
extraction happens in the reader's own Claude client, through `packages/mcp`, and this process never
talks to it.

Keep provider-specific logic in these adapters and depend on them from the domain modules, so a
provider can be swapped without touching business logic.

## Copies of what the app shows

Three things in this repository are copies of the app rather than the app itself: the README
screenshots, the captures in `docs/showcase`, and the recorded API answers the loading skeletons
are drawn from. All go stale silently, because nothing compiles them and no test reads what they
say.

**Regenerate them whenever a value a reader can see changes**, not only before a release. That is
the standing rule (decided 6 September 2026, after a gallery shot spent a month quoting a rate the
field no longer opens on): what the reader sees has to be right at all times, and the change that
moved the value is the change that owns its copies. `docs/showcase` is a copy too: the change that
alters a screen retakes its capture with `pnpm showcase`, and `pnpm showcase:status` lists the
captures older than their screen.

```bash
pnpm --filter @badlen/web screenshots   # the shots the README shows, or name a few
pnpm ghost-fixtures                     # the answers behind the skeletons
```

The rule is affordable only because neither regeneration writes anything but the change. For the
skeleton fixtures that took work, and the shape of it is worth knowing before touching the
generator: the demonstration account re-anchors itself to today at each start, so reading it off
whatever instance was up moved 728 lines of prices and dates per day of distance between two runs.
`tools/ghost-fixtures.mjs` therefore raises an instance of its own, on a frozen clock, and names
the ULID primary keys in order; two runs a month apart write byte-identical files. Keep that
property if you change it, or the rule above dies of unreadable diffs.

### Screenshots

The README screenshots come from the demonstration account, in English, so no real data is ever
published. Do not take them by hand: `apps/web/scripts/screenshots.mjs` owns the recipe, and it is
the only supported way to produce them.

```bash
# an instance seeded with DEMO_SEED_ENABLED=true, on whatever ports are free
WEB_URL=http://localhost:5173 pnpm --filter @badlen/web screenshots

# one or more shots by name, when only some views changed
pnpm --filter @badlen/web screenshots dashboard theme-gallery
```

A run with no arguments takes the six the README shows and no more; the script knows every other
view and takes it when it is named, which is the second line above. `docs/screenshots/` held
seventeen pictures nothing cited for as long as the default was everything, and showing the rest of
the application is the documentation site's job now: `tools/showcase.mjs` photographs it in both
languages for docs.badlen.fr/screens/.

It signs in as the demonstration account, sets the language, theme and appearance in `localStorage`
(`badlen:pref:lang`, `badlen-skin`, `badlen-theme-mode`), shoots each page at a 1280x820 viewport
and a device scale factor of 2, assembles a composite (`theme-slices` always, `dashboard-split`,
`mobile`, `theme-gallery`), then encodes each as WebP at quality 0.9 in the browser that took it
(`FORMAT=png` keeps the raw capture). A page shot lands around 160 kB. The script does not use
`pngquant`, whose 256-colour palette turned the logo's sock grey and its coin green.

**Why a script and not a browser driven by hand.** The app self-hosts its two typefaces through
`@fontsource` and `apps/web/src/fonts` (IBM Plex Sans for text and figures, JetBrains Mono for
codes). A capture whose browser does not get those woff2 files falls through the rest of
`--font-sans`, `--font-figures` and `--font-mono`, and since a `@font-face` whose `src` fails is not
replaced by a local font of the same name, the text lands on `system-ui` and the codes on the
fontconfig `monospace` default, Nimbus Mono PS on a stock Arch box. The page is then visibly wrong.
Every shot therefore asks for the nine faces by hand, waits
for `document.fonts.ready`, and then asserts over CDP (`CSS.getPlatformFontsForNode`) that the
glyphs on screen really came from the downloaded files; failed woff2 requests are watched too. A
capture that cannot prove it fails rather than writing a wrong-looking PNG. Keep that guarantee if
you touch the script: it is what makes the recipe durable, because it catches the fonts going
missing whichever way they go missing.

The composites are laid out in a headless page served from a temporary directory, with the app's own
woff2 files copied next to it, so a caption is set in the same typeface as the interface it labels.
`KEEP_WORK=/some/dir` keeps and reuses the intermediate captures, which is how a composite's layout
can be reworked without driving the browser through every page again.

### The loading skeletons

A skeleton here is the real page mounted a second time with its queries already answered and its
ink taken away (`apps/web/src/components/ghost/GhostPage.tsx`), so what is recorded is a set of API
answers rather than a layout: six files under `apps/web/src/components/ghost/fixtures/`, one per
page, written by `pnpm ghost-fixtures`. They ship inside the route chunk of the page they belong
to, so each stays under 8 kB gzip and the script prints both sizes. It needs docker and about
twenty seconds; [tools/README.md](https://github.com/Metalhearf/badlen/blob/main/tools/README.md#ghost-fixturesmjs--the-answers-the-loading-skeletons-are-drawn-from)
says what it starts and why.

## Commit conventions

- Commits and pull requests are authored solely by the contributor. Do not add co-author trailers.
- Commit subjects follow [Conventional Commits](https://www.conventionalcommits.org/): a type, an
  optional scope, then a concise imperative summary in English, under 72 characters. The release
  changelog is generated from these types, so pick the one a changelog reader needs:
  - `feat:` something a user can now do (`feat: add cost basis to positions view`)
  - `fix:` something that was wrong for a user (`fix(import): keep the sign of a refund`)
  - `perf:`, `refactor:`, `test:`, `docs:`, `build:`, `ci:`, `chore:` for the rest
    (`build(deps): bump the minor-and-patch group`)
- Keep prose in English. Avoid em dashes and en dashes; use commas, parentheses, semicolons or
  separate sentences instead.
- A section heading names what is under it: a noun phrase, a case (`When a price is old`), a reason
  (`Why every account is listed`), a mechanism (`How the figure is read back`). Not an interrogative
  clause standing where its own subject belongs (`What it totals`, `Ce qu'il totalise`). A heading
  may be a whole question, in the reader's person and with its question mark, on the FAQ and on the
  troubleshooting page and nowhere else.
  [`apps/api/src/common/section-headings.test.ts`](https://github.com/Metalhearf/badlen/blob/main/apps/api/src/common/section-headings.test.ts)
  holds the form and says what it cannot see.

## License

Badlen is open source under the [GNU AGPL-3.0](https://github.com/Metalhearf/badlen/blob/main/LICENSE).
Contributions are accepted under the [Contributor License Agreement](https://github.com/Metalhearf/badlen/blob/main/.github/CLA.md):
you keep the copyright on what you write, and you grant the author a perpetual copyright and patent
licence, with the right to sublicense and relicense. A version already released keeps the licence it
was released under. You sign it once, by posting the comment `I have read the CLA Document and I hereby sign the CLA`
on your first pull request: a workflow (`.github/workflows/cla.yml`) asks for it, blocks the merge
until it is posted and records the signature on the `cla-signatures` branch.
