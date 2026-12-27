# Tools

Things you run when you want to know something, most of them against a live instance.
Nearly none is part of `pnpm test`: each needs a server that is up and takes minutes,
which is the opposite of what a test suite is for.

Eighteen of the twenty-two are in use, and those are the eighteen documented below.
[`live-suites.mjs`](#live-suitesmjs--the-live-suites-the-way-ci-runs-them),
[`api-reference.mjs`](#api-referencemjs--the-reference-for-the-surface-a-key-opens),
[`check-ts7-blockers.mjs`](#check-ts7-blockersmjs--is-the-typescript-alias-free-to-go-yet)
[`ghost-fixtures.mjs`](#ghost-fixturesmjs--the-answers-the-loading-skeletons-are-drawn-from),
[`demo-series.mjs`](#demo-seriesmjs--the-curve-the-front-page-draws),
[`translation-status.mjs`](#translation-statusmjs--which-french-pages-have-fallen-behind),
[`showcase-status.mjs`](#showcase-statusmjs--which-captures-are-older-than-their-screen)
and [`price-index.mjs`](#price-indexmjs--the-price-series-the-salary-simulator-deflates-with)
are the eight to read first, because none of them is a measurement: the first is the half
of the gate `pnpm test` silently skips, the second needs nothing running at all, since it
reads the code and the API suite runs it on every `pnpm test` to refuse a reference that
has drifted, the third asks the npm registry one question on a schedule and is silent
until the answer changes, the fourth rewrites six files this repository ships, which
is why it raises the instance it reads rather than trusting whichever one is up, the fifth
freezes one household out of the demonstration model so the front page can draw the product
without re-reading it at every build, the sixth and the seventh read git rather than the
product, to say which French page and which picture of the application have fallen behind
what they are of, and the eighth is the only one that brings a figure into the product from
outside it. Then
come the five sweeps —
[`contrast`](#contrastmjs-every-page-on-all-twenty-four-palettes),
[`a11y`](#a11ymjs--what-a-screen-reader-announces-and-what-the-tab-lands-on),
[`touch`](#touchmjs--how-big-every-target-is-under-a-finger),
[`keyboard`](#keyboardmjs--every-page-walked-with-tab-and-nothing-else) and
[`privacy`](#privacymjs--every-page-with-the-amounts-switch-armed) — re-run at every
visual change to prove that a fix broke nothing, and beside them
[`docs-contrast`](#docs-contrastmjs--the-documentation-site-in-both-of-its-modes), which
asks the first of those five questions of the other half of the domain: the documentation
site, which has no session, no palette picker and two colour modes, and which no sweep
above can reach, and [`docs-touch`](#docs-touchmjs--the-documentation-site-under-a-finger),
which asks it the third and is the one sweep CI runs. And last
[`showcase.mjs`](#showcasemjs--the-products-own-screens-photographed), which measures
nothing and is the only one here that writes something the project ships: the images it
shows the world, retaken by a command rather than by hand so that no screen is ever shown
as it was six months ago, and
[`share-cards.mjs`](#share-cardsmjs--every-card-a-network-could-draw), which is the other
half of that: the one picture the project shows the world that is drawn rather than
photographed, and which until it existed could only be seen by building the whole site.

The gate they sit beside, and what it does and does not cover, is in
[CONTRIBUTING.md](../.github/CONTRIBUTING.md) under "Quality gate".

## The four kept for the record

The four below each answered one question during the work that wrote them, and the date
shown is the last day each was run. Nothing was deleted: the scripts are in `tools/`,
every one still has its `package.json` entry, and each row links to the recipe it was
documented with, in [ARCHIVE.md](./ARCHIVE.md). The day a question of the same shape comes
back, there is nothing to write again.

| Tool                           | Command                             | What it answers                                                                                                          | Served     |
| ------------------------------ | ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------ | ---------- |
| [`roundtrip.mjs`][roundtrip]   | `pnpm roundtrip --db … --api …`     | Does a reader's own backup, restored into a reader who never existed, come back row for row?                             | 2026-09-26 |
| [`edge-fixtures.mjs`][edge]    | `pnpm edge-fixtures --db … --api …` | Plants nineteen hostile rows — widest money, dates from 1900 to 2999, emoji, right-to-left — for the roundtrip to carry. | 2026-09-26 |
| [`responsive.mjs`][responsive] | `pnpm responsive`                   | At several screen widths: what overflows, what is drawn outside its card, what text is clipped.                          | 2026-11-12 |
| [`dialogs.mjs`][dialogs]       | `pnpm dialogs`                      | Opens every dialog, drawer and menu: does focus go in, stay in, leave by a key, come back, and can a mouse reach it all? | 2026-09-26 |

[roundtrip]: ./ARCHIVE.md#roundtripmjs--the-readers-own-backup-taken-and-given-back
[edge]: ./ARCHIVE.md#edge-fixturesmjs--a-database-built-to-hurt
[responsive]: ./ARCHIVE.md#responsivemjs--the-responsive-sweep
[dialogs]: ./ARCHIVE.md#dialogsmjs--every-dialog-drawer-and-menu-opened-and-keys-pressed-at-it

## `prune-runtime-image.mjs` — the one nobody runs by hand

```sh
pnpm prune-runtime-image <deployed root>
```

The odd one out: it answers no question and it is not run from a terminal.
`Dockerfile.api` calls it on the closure `pnpm deploy --prod` has just written, and it
takes two bites out of it — the packages an optional peer dragged into the store with
nothing linking to them, and the query compilers for the database engines this
application does not talk to. Together those two were 300 MB of an 814 MB image.

Why a script rather than two `rm -rf` lines in the Dockerfile: both bites delete files
out of a third-party package, and a list of names typed into a Dockerfile keeps matching
nothing the day the names move — the image grows back and nobody is told. So neither step
has a name typed into it. Each derives what it keeps from something the build itself
produced, the symlink graph for the first and the compilers `dist` names for the second,
and each exits non-zero when that derivation comes up empty. A pruning step that cannot
fail loudly is a pruning step nobody can believe a year later.

## `release-notes.mjs`: the notes a release is published with

```sh
node tools/release-notes.mjs v0.2.0
```

The other one CI runs: the `Release` job of `.github/workflows/ci.yml` publishes a tag's
GitHub release with what it prints, read from the commit types since the previous release.
It reads any tag that exists locally, so the notes can be read before the tag is pushed.
[CONTRIBUTING.md](../.github/CONTRIBUTING.md#the-notes-a-release-is-published-with) says
which commits it lists, and `apps/api/src/version/release-notes.test.ts` holds it to that.

## `live-suites.mjs` — the live suites, the way CI runs them

```sh
PG_PORT=55613 pnpm live     # a free port of your own, never 5432/5173/3001
```

Starts a postgres container of its own, runs every `apps/api/src/**/*.live.test.ts`, and
removes the container. About a minute. `KEEP=1` leaves the container up.

Why it exists: those suites open `LIVE_DB_URL` themselves and call `describe.skipIf` when
it is unset, so `pnpm test` reports them as skipped and says nothing further. A red one
therefore stays green on this machine until CI says otherwise, and the arrangement that
runs them exists only in the `Live database` job of `.github/workflows/ci.yml`.

It mirrors that job rather than approximating it: one server and three databases, the
file list found on disk instead of written down, `--no-file-parallelism` because two of
the files hold wall-clock budgets, and `src/data-io/roundtrip.live.test.ts` invoked twice
into two databases, since its seeding and restoring phases both create the same unique
email and cannot share one.

It ends on the job's own guard, and that is the step worth knowing about: vitest exits 0
on a file it skipped entirely, so a run that reached no database is green everywhere else.
Every file on disk must have been loaded as often as a step invokes it, nothing failed,
and nothing skipped but the roundtrip's two phases seeing each other's tests. The counts
are printed and asserted on nothing, so adding a live test leaves it silent.

The container is not negotiable, and that is the one design decision worth knowing: the
roundtrip needs databases that have never seen its account, Prisma 8 has no command that
empties one, and this repository depends on no `psql`. A fresh container is empty by
construction and costs about five seconds. The running instance's ports and its two
database containers are refused in the script rather than in a comment.

| Variable  | Default                 | What it is                                  |
| --------- | ----------------------- | ------------------------------------------- |
| `PG_PORT` | none, and required      | The host port for this run's own postgres.  |
| `PG_NAME` | `badlen-db-live-<port>` | The container name, if you want another.    |
| `KEEP`    | unset                   | `1` leaves the container up to look inside. |

## `api-reference.mjs` — the reference for the surface a key opens

```sh
pnpm api:reference          # write the reference page, in both languages
pnpm api:reference:check    # fail if either no longer matches the code
```

Writes the documentation site's REST API reference -- every route an API key reaches, each with the
scope it requires, the body it accepts and the shape it answers (the page counts them, so this does
not). Two files, `docs/src/content/docs/automation/api-reference.md` and its French twin under
`docs/src/content/docs/fr/`: the body is the same English the controller is written in and is not
translatable, so the French page is generated too, carrying a Starlight header and a note of its own
saying why the rest is in English. Left to Starlight, `/fr/automation/api-reference/` would
serve the English page whole under `<html lang="fr">`, with the English title in the French sidebar
and no notice of any kind -- measured on the built site rather than assumed. Needs no server and no
database; it builds the TypeScript program of `apps/api` and reads it.

Where each half comes from, because that is what keeps it honest. The verb, the path and
the scope come from the decorator nodes of `PublicApiController` -- not from a regex over
the text, which a decorator written inside a docblock fools, and not from the running app,
which would need a database to exist. The body comes from the DTO class the `@Body()`
parameter is typed with, its validators printed as they are written beside each field;
where a field's type was inferred from a zod schema (`CanonicalTransactionInput`, the
canonical import line), the schema's own checks are printed too, read from the sources,
since the built `.d.ts` apps/api compiles against has dropped them. The response comes
from the compiler's return type for the handler, rendered as JSON sees it: a `Decimal` and
a `Date` both leave as strings.

The run stops rather than guessing. A handler wearing a decorator this script has not been
taught, a handler with no `@Scopes`, a `@Body()` that is not a DTO class, a schema name
declared in two files: each of those exits non-zero with the reason.

`apps/api/src/api-keys/public-api-reference.test.ts` runs `--check` and then reads the
_runtime_ Nest metadata of the same controller, and the class-validator metadata of the
same DTOs, holding the file against both. That second reading is the point: an AST reader
can miss something the framework cannot, so a route or a field the reference does not
carry fails there. `mcp-surface.test.ts` beside it holds `packages/mcp` to the same
routes -- the calls it makes, the tools its README lists, and the scope set a key needs.

## `price-index.mjs` — the price series the salary simulator deflates with

```sh
pnpm price-index                     # refetch from Insee and rewrite the module
pnpm price-index:check               # fail if the module no longer matches Insee
pnpm price-index --allow-revisions   # accept a past month Insee has revised
```

Writes `apps/web/src/components/tools/priceIndex.ts`, the consumer price index
`/outils/salaire-et-inflation` reads: Insee's series `011814630`, base 2025, all
households, one value a month from January 1996. It ships in the repository rather than
being fetched at runtime, so the application contacts no sixth outside service, a
self-hosted instance with no outbound access keeps the whole tool, the screen can say
which month the prices stop at, and the screenshots and the tests give the same figure in
six months.

The seven things it refuses to write past are the point of it, and they come from what
2026 did to both price publishers: Insee's old `001759970` is now titled "Séries
arrêtées" and still answers 200 with data stopping in December 2025, and Eurostat's
`prc_hicp_midx` is frozen in the same way. A check that only asked whether the request
succeeded would have seen neither. So the run stops unless the `IDBANK` is the one asked
for, the title is word for word the one asked for, the title does not say the series is
stopped, the months are contiguous, the count has not gone down, no year-on-year change
exceeds ±15 points, and every month the file already carried still carries the same
value. That last one is the only soft refusal: Insee revises the IPC rarely, and a
revision is legitimate, so it asks for `--allow-revisions` rather than forbidding it.

Two different staleness failures, two mechanisms. `--check` needs the network and is
therefore not a unit test: `.github/workflows/watch-price-index.yml` runs it on the 20th of each
month, after Insee's mid-month publication, and its failure opens an issue. The
other failure is nobody refreshing at all, and
`apps/web/src/components/tools/priceIndex.freshness.test.ts` is what catches that, with no
network, four months after the last month in the file -- the reasoning for that number is
in its docblock.

## `logos.mjs` — the coin logos the app ships

```sh
pnpm logos   # repack @web3icons/core and rewrite the logos and their list
```

Rewrites `apps/web/public/logos/crypto/<TICKER>.svg` and `apps/web/src/lib/cryptoLogos.ts`, the
set `AssetMark` reads before asking for a file. Run by hand when a coin is added or every few
months: it is the only step that reaches the network (`npm pack`, then `npx svgo`), and the app
never fetches a logo. The coins are `COINS` in the script, the ones Yahoo quotes in euros, joined
to the package on their CoinGecko id because symbols collide. Logos are drawn straight on the
theme's ground, so it names any logo drawn only in near-black or only in white: those go in
`DARK_ONLY` or `WHITE_ONLY` in `AssetMark.tsx` and take the theme's ink. The licence and the
trademark notice sit beside the files, in `LICENSE`.

## `third-party-licenses.mjs` — the licences of what Badlen ships

```sh
pnpm licenses:write   # rewrite packages/brand/THIRD_PARTY_LICENSES.txt
pnpm licenses:check   # CI: the committed file is current, every licence is on the list
```

Reads the production closure of the API and of the web app from `node_modules`, plus the few
packages the demonstration and the documentation bundle, and reproduces each licence text once.
The web build (so the image and the demonstration) and the two sites copy it into their output. A package under a licence outside `ALLOWED` fails the check: that is
a decision to take, not to wave through. Run it after any dependency change; no network.

## `format-mdx.mjs` — the formatter the documentation site's pages go through

```sh
node tools/format-mdx.mjs            # write
node tools/format-mdx.mjs --check    # exit 1 on an unformatted or unparsable page
```

Run by `pnpm format` and `pnpm format:check` after Prettier, because Prettier cannot do
this half: its `mdx` parser reads MDX 1 and the site is built with MDX 3. On these 74
pages that reads a two-line `{/* ... */}` comment as emphasis and writes it back as
`{/_ ... _/}`, and indents a component sitting inside a list item one level deeper on
every pass, until it no longer closes the item. Both make `pnpm docs build` refuse the
page, which is why the Prettier glob left `.mdx` out and the pages were formatted by hand.

The chain here is `remark-mdx`, `remark-gfm` and YAML frontmatter, which is the syntax
`satteri` -- the engine Astro 7 builds these pages with -- implements. A page that does
not parse is reported and never written back, so an invalid page reddens the gate instead
of being quietly left alone.

One thing is normalised rather than preserved: a code span broken across lines is folded
onto one. The mdast node keeps the source's indentation after the line ending, and writing
that back inside anything indented adds to it again, so the page grows a level on every
pass. A line ending inside a code span is a space once rendered, so the fold changes
nothing a reader sees.

## `translation-status.mjs` — which French pages have fallen behind

```sh
pnpm translations          # the report
pnpm translations:check    # exit 1 if anything is late
```

English is the master of the documentation site and French derives from it, so a French
page is late by default: it is caught up after the English one moves, never with it. The
gap is invisible to everything else, because a stale translation is a valid page. It
builds, it links, it reads well, and it is only wrong about the product.

This compares the date of the last commit that touched each English page with the date of
the last commit that touched its French counterpart, read from one `git log` pass, and
sorts every page into caught up, late, not yet translated, or orphaned -- a French page
whose English original was renamed or deleted, served and about nothing.

A report and not a test, deliberately. A test would go red on the commit that improves an
English page, which is the commit that did nothing wrong, and stay red until somebody
translates; a gate that fires on the correct act is one people learn to skip. The commit
date is a proxy and the file says so: a reformat marks a translation late for nothing, and
a commit touching both sides at once marks nothing at all. Both are cheap. What it cannot
miss is the expensive case, an English page corrected weeks ago that nobody came back to.

The vocabulary those translations have to follow, and the writing rules, are in
[docs/TRANSLATION.md](../docs/TRANSLATION.md).

## `showcase-status.mjs` — which captures are older than their screen

```sh
pnpm showcase:status          # the report
```

An image never fails a test. The set was retaken on 2026-10-13 and the period control was
redrawn twelve hours later: `docs/showcase/` went on promising ten chips to the
documentation site, to the front page and to whoever cuts a video from it, and nothing
said so until somebody looked at one of the images.

So this asks of a capture what `translation-status.mjs` asks of a French page: the date of
each side. A capture is late when the newest commit that touched the sources of its screen
is more recent than the run that took it. A screen's sources are the shell every capture
holds (`main.tsx` and what it reaches without crossing a `lazy` boundary, which is the
router's own split), the page its route mounts and everything that page imports, and the
locale files of the namespaces that closure names: about fifty of the two hundred and
seventy modules of the web app, so a change to one page leaves the other captures alone.
The route comes from `App.tsx` and the entries from `showcase.mjs`, so neither side is
written down twice; a route the router does not declare stops the run rather than being
guessed at.

A screen is more than its modules, though, and what it draws is data. So three more
sources answer by the same dates. The API modules behind it: every path the screen's own
closure spells is matched to the controller that answers that prefix, and that
controller's imports join its sources, which keeps the subset -- the performance screens
follow `analytics`, the budget ones `budget`, the fees ones `fees`. Those paths are read
off the syntax tree and not off the text, because `wealthScreen.ts` and `navigation.ts`
each name one in a doc comment, and a string equal to a route the router declares is a
link rather than a request. The shared package, reached by the names a module imports from
it: its barrel re-exports every module, so walking it would put the payroll behind every
capture, and the names are what a screen draws. And the demonstration seed, with the
taxonomy and the model it writes from: one account is what all eighty-six captures
photograph, so there is no subset to name and a commit there marks every one of them.

When a capture was taken comes from `taken.json`, written beside `frames.json` by the run
that took it. Git alone cannot answer it: a retake that comes back byte for byte writes no
commit, and the image would be called late for ever. A set taken before that record
existed falls back to the image's own last commit.

A report and not a test, for the reason the translation one gives, and not a
step of the gate: the commit that redraws a control has done nothing wrong, and reading
these dates costs seconds where retaking the set needs a live instance and a browser. The
proxy errors are the same two: a reformatted component asks for a retake that changes
nothing, and a change the screen does not draw at rest is marked all the same. What it
cannot miss is the expensive case.

One thing it does not see, on purpose: the demonstration's own drift, which moves dates
and the month in progress with no commit at all -- that is what rules out comparing images
instead of dates, since a pixel comparison would fire every day on nothing.

## `check-ts7-blockers.mjs` — is the TypeScript alias free to go yet?

```sh
pnpm ts7:check     # prints nothing, exits 0, while either blocker still pins a 6
```

Two TypeScript packages are installed side by side, and the root `package.json` says why:
`@typescript/native` is the 7 that compiles everything, and `typescript` is an alias of
`@typescript/typescript6` that compiles nothing and exists only because two tools refuse
to load beside a 7 — `typescript-eslint`, whose parser declares `typescript >=4.8.4
<6.1.0` as a peer, and `@nestjs/cli`, which depends on `typescript ~6.0.2` outright and
is what `nest build` runs.

The release date of that debt is not ours to pick, and nothing here would announce it: a
package installed under an alias never shows up in `pnpm outdated`, so the range could
open months before anyone looked. This script is that announcement. It reads the
`typescript` range the _latest published_ version of each blocker declares, and speaks
only when both accept a 7 — one of the two opening is not a release — printing what to
delete when it does.

Two properties worth keeping if it is ever edited. It is silent when there is nothing to
say, because a watch that prints on every run is one that gets filtered out. And an
unreachable registry, or a range its reader does not recognise, is reported as "unknown"
on stderr and exits 0, never as an opening and never as a failure: a check that reddens
because a registry blinked is a worse thing than the debt it watches.

[`.github/workflows/watch-ts7.yml`](../.github/workflows/watch-ts7.yml) runs it on
Mondays and by hand. Not in the local quality gate, and not in `check`: the answer moves
when someone else publishes a release, never because of a commit here, and that gate is
offline and fast on purpose.

## `ghost-fixtures.mjs` — the answers the loading skeletons are drawn from

```sh
pnpm ghost-fixtures     # needs docker; about twenty seconds
```

Rewrites the six files under `apps/web/src/components/ghost/fixtures/`. A skeleton in
this app is not drawn: it is the real page, mounted a second time with its queries
already answered and its ink taken away
(`apps/web/src/components/ghost/GhostPage.tsx`). What is recorded is therefore not a
layout but a set of API answers, one file per page, trimmed to 24 entries per array at
any depth and kept under 8 kB gzip, which the script prints.

Run it whenever a value a reader can see changes. That rule, and the other artefact it
covers, are in
[CONTRIBUTING.md](../.github/CONTRIBUTING.md#copies-of-what-the-app-shows).

**Why it raises its own instance instead of reading yours.** The rule is only bearable if
the diff holds the change and nothing else, and read off whatever instance was up these
files held far more: the demonstration account re-anchors itself to today at each start
(`apps/api/src/demo/demo-seed.service.ts`), so a single day between two runs moved 728
lines of prices and dates nobody had touched. So the instance is the script's own: a
postgres container, a database that has never been seeded, and the compiled API booted
with `Date` frozen on the `CLOCK` constant at the top of the script. The last thing still
moving was the random tail of the ULID primary keys, which `stableIds` replaces with a
counter. Two runs a month apart then write byte-identical files, and moving `CLOCK` is
the one deliberate way to make all six change.

It compiles `@badlen/shared` and `@badlen/api` first, because these have to be the
answers of the code in the tree rather than of a `dist/` from last week.

| Variable   | Default    | What it is                                  |
| ---------- | ---------- | ------------------------------------------- |
| `PG_PORT`  | a free one | The host port for this run's own postgres.  |
| `API_PORT` | a free one | The port this run's own API listens on.     |
| `KEEP`     | unset      | `1` leaves the container up to look inside. |

## `demo-series.mjs` — the curve the front page draws

The first screen of `docs/` shows the application's wealth card rather than a photograph of
it (`site/src/components/NetWorthPanel.astro`), and this writes the figures it
draws: one year of daily points out of `apps/api/src/demo/demo-model.ts`, what each asset
category was worth on each of them, the three figures the card's header prints and the words
around them, formatted in both languages by `@badlen/shared`. It lands in
`site/src/components/demo-series.json`, through Prettier and under this repository's
own configuration, because `pnpm format:check` reads that file like any other.

Frozen, and that is the decision rather than a shortcut. Calling the model from the Astro
frontmatter would re-anchor the household at every build, which is a diff of 366 points for
no reason a reader could name, and it would leave the site agreeing with the live
demonstration on the day it was built and quietly disagreeing on every day after. A file has
no such claim to keep: it is one household read on one day, and it says which day.

```sh
pnpm demo-series              # today
ANCHOR=2026-10-13 pnpm demo-series
```

Run it when the model changes shape — a category added, a holding added, the history
lengthened — or when the figures on the front page should be a younger household. Not on a
schedule. It needs nothing running: no database, no browser, no instance. It reads
`demo-model.ts` in Node directly (type stripping, plus one resolve hook for this
repository's extensionless imports), refuses to write a file whose bands do not add up to
its own gross wealth, and prints what it wrote.

## `share-cards.mjs` — every card a network could draw

Renders the picture a network draws beside this site's address — `site/src/shareCard.ts`,
the product's own drawing — without building the site: the four drawings that file holds,
in both languages, at both sizes, into one directory.

```sh
pnpm share-cards              # the whole series into tools/share-cards-out/
OUT_DIR=/tmp/cards pnpm share-cards
```

Sixteen images, because the question this answers is never about one of them. A new mark,
a reworded sentence or a palette change reaches all four drawings and both halves of the
site at once, and the only way to judge that is to have the series in front of you. The
two sizes are 1200, which is what a network is served and what the card is composed at,
and 400, which is what a feed actually draws it at: `shareCard.ts` says in its own words
that the second is the test, and a drawing that reads at 1200 and not at 400 has failed.
The run names the drawing the site currently ships.

It needs nothing running: no database, no browser, no instance. It reads the product's
drawing in Node directly (type stripping, plus the resolve hook `demo-series.mjs` uses for
this repository's extensionless imports), so it holds no copy of a colour, a word or a
measurement, and refuses to write an image whose width is not the one it was asked for.

## `press-kit.mjs` — the logo's PNG files and the kit's archive

Renders the PNG files the press kit page offers (`packages/brand/logo/png/`) from the SVG
files beside them, and packs both into `packages/brand/logo/badlen-press-kit.zip`.

```sh
pnpm press-kit
```

The SVG files stay the masters: run it again after any of them changes, and commit what it
writes. The symbol comes out at 64 to 1024 pixels, the logos at their own size and twice
it, in colour, black and white. The archive carries a fixed date, so a run that changes no
SVG changes no byte of it. It needs nothing running beyond the site's own `sharp`.

## `contrast.mjs`: every page on all twenty-four palettes

Visits every page of a running Badlen and, on each one, measures the contrast of every
piece of text, every field border and every unlabelled icon against the colour actually
painted behind it, once per palette, which is twelve skins in two appearances.

A contrast is arithmetic: it is computed, not discussed, and a value under the floor is a
fact about the product rather than an opinion about it. The floors are WCAG AA: **4.5:1**
for ordinary text, **3:1** for large text (>= 24 px, or >= 18.66 px at weight 700+) and
for the non-text things that carry meaning.

Nothing here pairs tokens two at a time. The value that matters is the one a reader's eye
receives, and a `color-mix`, a translucent overlay or an ancestor's `opacity` each produce
a colour no token holds: for every target it composites the painted stack down to the
first opaque layer and measures the rendered ink against that.

### Running it

Against a stack you have already started, in the Playwright image that matches the pinned
version:

```sh
docker run --rm --network host \
  -v "$PWD:$PWD" -w "$PWD" \
  -e BASE=http://localhost:5173 \
  -e OUT_DIR=/tmp/contrast \
  -e CHROMIUM_PATH=/ms-playwright/chromium-1234/chrome-linux64/chrome \
  mcr.microsoft.com/playwright:v1.62.0-noble \
  node tools/contrast.mjs
```

On a machine with the Chromium system libraries installed, the same run without Docker is
`BASE=http://localhost:5173 pnpm contrast`. One route on all twenty-four palettes takes
about half a minute; the whole app takes minutes.

| Variable                         | Default                  | What it is                                                                               |
| -------------------------------- | ------------------------ | ---------------------------------------------------------------------------------------- |
| `BASE`                           | `http://localhost:5173`  | The instance to measure. Any address; there is none in the file.                         |
| `ROUTES`                         | the routes of `App.tsx`  | Comma-separated paths, leading slash or not. Setting it also turns link discovery off.   |
| `SKINS`                          | the twelve of `skins.ts` | Comma-separated skin ids, both appearances each. An unknown one is refused, not ignored. |
| `STATES`                         | `rest`                   | `rest`, `hover`, `focus`, comma-separated. An unknown one is refused, not ignored.       |
| `WIDTH`, `HEIGHT`                | `1280`, `900`            | The viewport. Under 52rem the tables become cards.                                       |
| `OVERLAYS`                       | unset                    | `1` measures what a click opens instead of the page at rest. See below.                  |
| `SIGNED_OUT`                     | unset                    | `1` measures the screens that exist before a session. See below.                         |
| `OUT_DIR`                        | `tools/contrast-out`     | Where `contrast.json` goes. Git ignores the default.                                     |
| `CHROMIUM_PATH`                  | Playwright's own browser | A browser binary, when you need a specific one.                                          |
| `CONTENT_TIMEOUT`                | `20000`                  | How long a page gets to show real content before it is filed as unmeasured.              |
| `BADLEN_USER`, `BADLEN_PASSWORD` | `demo`, `demo`           | The account the sweep signs in as.                                                       |

### Reading the report

**`PAGES NEVER MEASURED`** comes first, for the reason it does in the responsive sweep: it
is the only section that says what the run does _not_ know, and every other section is
silent about those pages.

**`UNDER THE FLOOR`** is the findings, worst ratio first, grouped by what draws them. One
component under the floor on nineteen palettes is one defect and not nineteen, so each
line carries the worst ratio it reaches, the palette it reaches it on, the composited
colours it was measured between, and how many palettes and routes it appears on.

**`AT RISK OVER A BACKGROUND IMAGE`** is text that clears the floor against its surface and
would not against a colour its own background image paints there. The app's paper texture
is a `radial-gradient` of half-pixel dots over the whole document, so this section is
mostly that: whether a dot that covers a fraction of a percent of a letter's box matters
is a look at the screen, not a number, which is why it is reported apart instead of being
counted either way. A hero gradient covering a card is the case worth reading here.

**`NOT MEASURED, THEIR MARKS CARRY THEIR OWN COLOUR`** is the drawings this tool has
nothing to say about: every chart, whose marks are painted in the `--c-*` hues by the
shapes themselves. An `<svg>` this section names is not a clean `<svg>`, it is one nobody
measured, and printing it is what keeps that difference visible.

### Why `STATES=rest,hover,focus` is not a luxury

A state is a rendering like any other, and a defect can be drawn in one and in no other. The
mechanism is a translucent wash having no ground of its own: every ink of this app sits at
its exact floor against `--surface-2`, so a wash that ends up over that ground has already
spent a margin that no longer exists. A chip inside a button that paints itself
`--surface-2` on hover, and a phrase asking for `focus-visible:bg-brand/10`, are both that
shape, and neither is reachable at rest.

The cost is one run instead of three: 54 routes, 24 palettes and 3 states take about 25
minutes, because a state re-measures only what can hold it.

One caution that costs a whole run: **write nothing under `apps/web/src` while a sweep is
running**. Vite's watcher reloads the page under the browser, and a reload in the middle of a
measure kills it with `Execution context was destroyed, most likely because of a navigation`.
Creating and deleting a scratch test file was enough to end a run at its thirteenth route.

### What a click opens: `OVERLAYS=1`

Everything above measures a page nobody has touched, and a dialog is not in the document
until a control is pressed. So the eight modal windows, the drawers and the home-made
dropdown are in no contrast run at all, on any palette, without this switch.

```sh
BASE=http://localhost:5173 pnpm contrast:overlays
```

It presses the controls of each route the way `dialogs.mjs` does, and measures the colours
_inside_ whatever opens on top, on the same twenty-four palettes and against the same
floors. The pressing itself is `tools/lib/badlen-overlays.mjs`, imported by both sweeps:
one walk, so that the two of them open the same things the same way.

Three things about it are worth knowing before reading its report:

- **The panel is measured, not the page under it.** `collect` is scoped to the open
  overlay, so the six hundred rows of `/operations` behind a dialog are not
  measured again under its name. Only what is _found_ is narrowed: the surface each
  target is
  measured against is still composited from the document root down, which is where the
  backdrop and the page behind it are.
- **One overlay is measured once.** The same panel reached from two routes is the same
  panel, and the palettes it is measured on do not depend on the page behind it. The route
  line says how many openings were skipped for that reason.
- **`EVERY OVERLAY THIS RUN MEASURED`** is the inventory, and it is there for the reason
  `dialogs.mjs` prints its own: a panel behind a link, a drag, a hover or a second click is
  opened by neither sweep, and a silence about it must not read like a clean measure of it.

`OPEN_WAIT`, `MAX_CANDIDATES` and `TRIES_PER_SIGNATURE` mean what they mean in
`dialogs.mjs` and default to the same values. `STATES` still works: a state is forced on
the whole page with the overlay open, so `STATES=rest,hover` measures a dialog's hover
colours too, at twice the run time.

### What is before a session: `SIGNED_OUT=1`

Every run above starts by signing in, and `/connexion` sends a signed-in browser away by
itself. So the first screen an unknown reader ever sees, and the two password screens
beside it, are in no signed-in run at all on any palette: with a session the sweep cannot
reach them.

```sh
BASE=http://localhost:5173 SIGNED_OUT=1 pnpm contrast
```

There is no sign-in, no link discovery, and the redirect check is off (landing on the login
form is this run working, not a dead session). What it measures is `PUBLIC_ROUTES` in
`tools/lib/badlen-page.mjs`: `/connexion`, `/mot-de-passe-oublie` and `/reinitialiser`,
which draws its form before the token is checked so any string gets the screen.

It is a separate run rather than three more routes because the two lists exclude each
other: a browser has a session or it has not, and it reaches one list or the other.
`SKINS`, `STATES`, `WIDTH` and `ROUTES` all still work; `ROUTES` with `SIGNED_OUT=1` is how
you measure one of the three on its own.

### The seven things it had to learn

- **Colour is animated.** Thirty-six components carry a `transition-colors`, so swapping a
  palette starts hundreds of 160 ms fades at once and `getComputedStyle` returns whatever
  frame it lands on: read mid-fade, one palette's ink is measured against another's
  surface, which reads around 1.01:1. It injects `transition: none` rather than waiting,
  which is a guess at the longest fade on the page.
- **`opacity: 0` is not a contrast defect.** The rail's collapse handle is invisible until
  the rail is hovered; composited, it read as a white icon on white on all twenty-four
  palettes. Its hover state is real and is what `STATES=hover` is for; at rest there is
  nothing on screen to measure.
- **A background image is not a reason to give up.** Filing everything over one as
  unmeasurable costs 168 components on a single page, the paper texture being above all of
  them. Giving up there is giving up on everything.
- **A colour is painted, not parsed.** Tailwind v4 writes every colour-with-opacity as a
  `color-mix(in oklab, …)` and Chrome hands it back in that space:
  `oklab(0.945947 -0.000286 0.0124 / 0.4)`. Read as three numbers that is black, so a 40 %
  card tint over white reads as a `#999999` backdrop. Colours are painted onto a 1x1
  canvas over white and over black, which gives the alpha from the distance between the two
  readings and the colour from the black one, and works in every space a browser accepts.
- **An `<svg>` paints nothing.** `fill` and `stroke` on the root only matter because the
  shapes inside inherit them, which is how a lucide icon works: the root carries
  `stroke="currentColor"` and its four paths draw with it. A chart is the other shape —
  every recharts mark sets its own `fill`, nothing inherits, and the root's computed `fill`
  stays at the CSS initial value, `rgb(0, 0, 0)`. Read regardless, that initial black
  becomes the ink of every chart and reports a sparkline at 1.08:1 on dark palettes, in a
  colour painted nowhere on the page. The root's colour is only ink when a visible painting
  descendant actually draws with it, and the drawings that fail that test are printed under
  `NOT MEASURED, THEIR MARKS CARRY THEIR OWN COLOUR` rather than dropped. Their marks are
  the `--c-*` hues and this tool says nothing about them.
- **Inside an `<svg>`, `color` is not the ink.** The letters of an axis label are painted by
  `fill`, and recharts sets that per element; `color` is only what `currentColor` would
  resolve to. Read as `color`, every tick on every chart is measured in the ink of the
  page rather than in its own.
- **A `Range` measures the box the text wants, not the box it gets.** `sr-only` is one
  pixel of box with `overflow: hidden` over it, and the words inside overflow it silently;
  a `Range` around them comes back a hundred pixels wide, so a screen-reader label read as
  ordinary text in a colour no eye receives. The 4 px rule only catches the short ones.
  Text is therefore skipped when it or an ancestor is clipped to under 4 px, and the run
  counts them at the end: WCAG 1.4.3 is about perceiving text visually, and text that is
  not rendered visually has no ratio to clear.

It measures twenty-four palettes on one page load: `ThemeProvider` writes `data-theme` and
`data-skin` on `<html>` and every token is an attribute selector, so a palette change is
two attributes and a recomputed cascade. The attributes are read back after each measure:
if React had put its own values back, every palette after the first would be a copy of the
default reported under another name.

## `docs-contrast.mjs` — the documentation site, in both of its modes

The same arithmetic as [`contrast.mjs`](#contrastmjs-every-page-on-all-twenty-four-palettes),
pointed at the other half of the domain. `docs/` is an Astro and Starlight site: 110 static
pages, no session to open, no palette to pick and two colour modes, so nothing in the sweep
above can reach it and nothing in it needs twenty-four palettes. What the two share is
`tools/lib/contrast-measure.mjs`, the part that has to be identical — the compositing and
the ratio — because a contrast is the same question on both halves of a site and has to
have the same answer.

It measures one page of each shape rather than all 110: a documentation site is the same
six layouts a hundred times over, and measuring every page would be the same finding a
hundred times. The default list is a home, a page that is mostly code, a page of tables, a
page of asides, a page of numbered steps, the same shape in French and the address a reader
mistypes. The front page is a site of its own, dressed by `site/src/styles/glass.css` and the
only one carrying the room: run it again against that site's preview with
`ROUTES=/,/fr/,/press-kit/`. Then it presses the search control and measures what opens,
which is the one thing on the site that is not in the document until somebody asks for it.

Before it reads a page it lands every scroll appearance (`glass.css` holds a `[data-reveal]`
at `opacity: 0` until a reader arrives, and a target at zero opacity is refused). Without
that it measured **24 of the front page's 369 targets** and called the page clean, which is
how 94 texts under the floor sat behind a green sweep. Each line now also reports how many
targets nothing painted, so the next time this shrinks it says so instead of going quiet.

### Running it

Against a built site being served — `pnpm --filter @badlen/docs build` then
`pnpm --filter @badlen/docs preview`, or the same two with `@badlen/site` — in the Playwright
image:

```sh
docker run --rm --network host --user "$(id -u):$(id -g)" -e HOME=/tmp \
  -v "$PWD:$PWD" -w "$PWD" \
  -e BASE=http://127.0.0.1:4321 \
  -e CHROMIUM_PATH=/ms-playwright/chromium-1243/chrome-linux64/chrome \
  mcr.microsoft.com/playwright:v1.63.0-noble \
  node tools/docs-contrast.mjs
```

On a machine with the Chromium system libraries installed, the same run without Docker is
`BASE=http://127.0.0.1:4321 pnpm docs:contrast`. The whole list takes about a minute.

| Variable          | Default                   | What it is                                                                   |
| ----------------- | ------------------------- | ---------------------------------------------------------------------------- |
| `BASE`            | `http://localhost:4321`   | The site to measure. Any address; there is none in the file.                 |
| `ROUTES`          | one page of each shape    | Comma-separated paths, written whole with the leading slash.                 |
| `MODES`           | `dark,light`              | Which colour modes to read. One name per run of the page, no reload between. |
| `SKINS`           | the page's own            | The application's palettes to put on `data-skin`. See below.                 |
| `PREFERS`         | `dark`                    | What the operating system pretends to ask for. See below.                    |
| `SEARCH`          | on                        | `0` skips the search panel.                                                  |
| `WIDTH`, `HEIGHT` | `1280`, `900`             | The viewport. Under 50rem the sidebar folds and the table of contents moves. |
| `OUT_DIR`         | `tools/docs-contrast-out` | Where `docs-contrast.json` goes. Git ignores the default.                    |
| `CHROMIUM_PATH`   | Playwright's own browser  | A browser binary, when you need a specific one.                              |

### Why `SKINS` exists on a site that has no palette picker

It had none until the front page drew the product in its first screen. That panel is painted
by the twelve `[data-skin]` blocks of `apps/web/src/index.css` — the application's own
palettes, sliced out at build time rather than copied — and a bar control switches between
them, so the front page has twenty-four colour states where the rest of this site has two.
Unset, nothing touches `data-skin` and the sweep behaves as it always did. Given a list, the
run multiplies: every named palette in every mode.

```sh
BASE=http://127.0.0.1:4321 \
SKINS=badlen,minimal,tokyo-night,catppuccin-mocha,dracula,nord,rose-pine,gruvbox,solarized,github,ayu,high-contrast \
ROUTES=/,/fr/ SEARCH=0 pnpm docs:contrast
```

The names are `apps/web/src/theme/skins.ts`'s. The search panel is Starlight's and carries
no palette, so it is measured in the two modes and nothing else.

### Why `PREFERS` is a variable and not a constant

Expressive Code states the colours of a code frame three times: once as its dark default,
once inside `@media (prefers-color-scheme: light)`, and once under `[data-theme='light']`.
Two of the four combinations are therefore reachable only by a reader whose system
disagrees with their choice — a light desktop and a reader who picked night, or the
reverse — and a run that fixes the system preference never sees either. So the variable
exists and the honest answer is two runs, one each way. Both were clean when this was
written: 1 836 targets a run, 3 672 in all, none under its floor.

One trap, paid for once: the colours a mode change produces do not land in the same frame
the attribute is written in. `.copy button` carries a 0.2 s transition on its background,
and a measure taken right after the swap reads the mode the reader has just left — a light
grey button reported on a night ground, at 2.06:1, which is a colour nobody ever sees.
`installMeasure` kills every transition on the page before it reads anything, which is why
the sweep is right and the hand-written probe that found that "defect" was wrong.

## `docs-touch.mjs` — the two static sites, under a finger

[`touch.mjs`](#touchmjs--how-big-every-target-is-under-a-finger)'s question asked of every
page in the sitemap of the site `BASE` serves, the documentation or the front page, at 390,
360 and 320 pixels with a coarse pointer, against the
same 36px floor and through the same in-page measure, `tools/lib/touch-measure.mjs`. A link
inside a sentence is exempt there, as WCAG 2.5.8 allows; every other target counts. The
floor itself is the `@media (pointer: coarse)` block at the end of `docs/src/styles/starlight.css`
and the `pointer-coarse:` utilities of the front page (`site/`).

It exits 1 on any target under the floor, and the `Docs touch targets` job of `.github/workflows/ci.yml`
runs it on every push or pull request that touches the sites against a fresh build of each site: the site had no guard at all until 2026-10-23, and
4 134 of its 6 874 targets had drifted under the floor by then. The whole sitemap took 4 to 5 minutes
on the two shared cores this was written on.

```sh
pnpm --filter @badlen/docs build && pnpm --filter @badlen/docs preview --port 4321 &
docker run --rm --network host --user "$(id -u):$(id -g)" -e HOME=/tmp \
  -v "$PWD:$PWD" -w "$PWD" \
  -e BASE=http://127.0.0.1:4321 \
  -e CHROMIUM_PATH=/ms-playwright/chromium-1243/chrome-linux64/chrome \
  mcr.microsoft.com/playwright:v1.63.0-noble \
  node tools/docs-touch.mjs
```

`ROUTES` (paths written whole, leading slash included), `WIDTHS`, `FLOOR` and `OUT_DIR` change
what it measures and where `docs-touch.json` lands. It opens every disclosure of a page before
measuring, since a closed `<details>` draws nothing and its links are targets the moment it
opens.

One trap: `docs/node_modules/.astro/data-store.json` caches rendered pages, and a cached page
can name an Expressive Code stylesheet the current build no longer writes. Its copy buttons
then lose their styles and measure 16 x 6. Delete that directory and build again.

## `a11y.mjs` — what a screen reader announces, and what the tab lands on

Walks every page of a running Badlen and reports, for each one: the elements a tab stops
on that announce nothing, the tab stops a screen reader is told do not exist, the controls
and images exposed with no accessible name, and the tables whose cells have no header to be
announced with.

Nothing here computes an accessible name. That computation has eight steps and a dozen
exceptions, and every hand-rolled version of it invents findings and misses defects; the
names come from `Accessibility.getFullAXTree`, which is the tree the browser hands to
assistive technology. The DOM is reached only afterwards, to say which component a nameless
node was.

### Running it

```sh
docker run --rm --network host \
  -v "$PWD:$PWD" -w "$PWD" \
  -e BASE=http://localhost:5173 \
  -e OUT_DIR=/tmp/a11y \
  -e CHROMIUM_PATH=/ms-playwright/chromium-1234/chrome-linux64/chrome \
  mcr.microsoft.com/playwright:v1.62.0-noble \
  node tools/a11y.mjs
```

Without Docker, `BASE=http://localhost:5173 pnpm a11y`. One page load per route and no
palettes, so the whole app takes about two minutes. `BASE`, `ROUTES`, `WIDTH`, `HEIGHT`,
`OUT_DIR`, `CHROMIUM_PATH`, `CONTENT_TIMEOUT`, `BADLEN_USER` and `BADLEN_PASSWORD` mean
what they mean in the sweep above. Four more belong to the overlay run below:
`OVERLAYS` (unset; `1` presses instead of reading), `OPEN_WAIT` (350 ms, a ceiling: the walk goes on as soon as the panel has settled), `MAX_CANDIDATES`
(80 controls pressed per route) and `TRIES_PER_SIGNATURE` (2 routes before a control that
has opened nothing is dropped). That run writes `a11y-overlays.json` rather than
`a11y.json`, and takes about a quarter of an hour for the 54 routes, a third of it on
`/operations`.

### Reading the report

**`PAGES NEVER MEASURED`** first, again: it is the only section that says what the run does
not know.

**`TAB STOPS THAT ANNOUNCE NOTHING`** is the tab order walked element by element, keeping
those with an empty accessible name and no words of their own. Both halves matter. Whether
an element is in the tab order is read from the page, because three of the things that take
it out are not on the element itself (an `inert` ancestor, a box of no size, an inherited
`visibility: hidden`). And an empty accessible name alone is not silence: a reader landing
on a nameless `<span tabindex=0>` reads what is inside it, which is what the glossary terms
of this app are, so a nameless tab stop holding words is counted at the end and not
reported. The exception is `role="application"`, which tells a screen reader to stop reading
and hand every key to the page: a nameless one is silent however full of words it is, and
that is what recharts draws on every chart of this app.

**`TAB STOPS ABSENT FROM THE ACCESSIBILITY TREE`** is the same walk, for the elements whose
node is ignored — inside `aria-hidden`, or made presentational by a role. The keyboard
reaches them and the reader has been told they are not there, so the stop announces nothing
at all and has to be tabbed out of.

**`NO ACCESSIBLE NAME, OUTSIDE THE TAB ORDER`** covers what the tab order cannot: an `<img>`
is not focusable. An `<img alt="">` never appears here, being dropped from the tree before
the roles are read, which is exactly the decorative exemption.

**`TABLES WITH NO HEADER CELL`** is a `<table>` with more than one row and no `th` nor
`role="columnheader"`. A reader announces a data cell as "column header, value"; with no
header cell there is no first half and a row of five values is announced as five values.

Without `OVERLAYS=1`, the report is a page **at rest**. A menu that is closed, a dialog that
is not open and a tooltip nobody has hovered are not in the tree, so they are in no line of
it: their silence there says nothing.

### What a click opens: `OVERLAYS=1`

`OVERLAYS=1 pnpm a11y:overlays` presses the controls of each route instead of reading the
page, and asks the same four questions of whatever appears on top of it. The pressing is
`tools/lib/badlen-overlays.mjs`, the same walk every other sweep that opens something
uses, so they all open the same panels the same way and none of them has its own copy of a
sign-in or of a click loop.

The reason for it is the shape of the defect it looks for. A close cross, the entries of a
menu and the fields of a drawer are exactly the controls that reach a page with no name, and
none of them exists in the document until something is pressed. Fourteen distinct panels of
this app are in this run and in no line of the sweep at rest.

Inside a panel, the collection is bounded to it. Every element under the overlay is marked
`data-a11y-in`, and the marks are what tell the panel apart from the accessibility tree of
the whole document, which is what `getFullAXTree` answers whatever is open: without the
bound, the two hundred rows of `/operations` would be measured again under the
name of each dialog drawn in front of them. A panel whose signature has already been
measured on
another route is opened, counted as a repeat, and closed.

**`WHAT WAS OPENED`** at the end of the report is not decoration. A panel with nothing to
report and a panel nobody opened leave the same blank in the four sections above, and this
list is the only thing that tells them apart. What it will not hold: a panel behind a
control that commits something, since the walk refuses to press "Supprimer" or "Enregistrer"
on an instance that may hold real data.

Proven the way the others are, on a hand-written page carrying one planted defect of each
kind inside a dialog that is in the document all along and merely un-hidden on click: an
icon-only button, a field with no label, an `<img>` with no `alt`, a focusable button inside
an `aria-hidden` subtree, and a three-row table with no header cell. It names all five, and
leaves alone the `<img alt="">`, the nameless `<span tabindex=0>` holding words, and the
two-row table that has its `<th>`.

## `touch.mjs` — how big every target is, under a finger

Opens every page of a running Badlen on a touch device and measures the region a finger can
land on for each tappable thing, on a phone and on a tablet. The floor is 36 px in both
directions, which is this project's own choice (`pointer-coarse:min-h-9`, spelt out in
`components/ui.tsx`): above the 24 px WCAG 2.2 asks at level AA (SC 2.5.8), below the 44 px
it asks at AAA (SC 2.5.5), and still clear of the ~34 px a 9 mm fingertip covers.

It exists because `apps/web/src/test/touchFloor.test.ts` reads the sources. That test proves
the floor is _spelt_ right and cannot prove it is _reached_: jsdom resolves no media query,
so a `pointer-coarse:` class that never applies renders exactly like one that does, and a
control that was never given the class at all is invisible to it in both senses.

### Running it

```sh
docker run --rm --network host \
  -v "$PWD:$PWD" -w "$PWD" \
  -e BASE=http://localhost:5173 \
  -e OUT_DIR=/tmp/touch \
  -e CHROMIUM_PATH=/ms-playwright/chromium-1234/chrome-linux64/chrome \
  mcr.microsoft.com/playwright:v1.62.0-noble \
  node tools/touch.mjs
```

Without Docker, `BASE=http://localhost:5173 pnpm touch`. Two page loads per route, one per
screen, so the whole app takes about a quarter of an hour. `BASE`, `ROUTES`, `OUT_DIR`,
`CHROMIUM_PATH`, `CONTENT_TIMEOUT`, `BADLEN_USER` and `BADLEN_PASSWORD` mean what they mean
in the sweeps above. Two more are its own: `FLOOR` (36) and `VIEWPORTS`
(`390x844,820x1180` — a phone and a tablet, because half of this app's coarse-pointer rules
are written `max-lg:` and the two sides of that line are different markup). Four belong to
the overlay mode below: `OVERLAYS` (unset; `1` presses instead of reading), `OPEN_WAIT`
(350 ms, a ceiling: the walk goes on as soon as the panel has settled), `MAX_CANDIDATES`
(80) and `TRIES_PER_SIGNATURE` (2).

**The finger is emulated, and the run says so out loud.** `hasTouch: true` is what makes
`(pointer: coarse)` match in Chromium; without it every `pointer-coarse:` utility in the app
is inert. So the media query is asked of the browser on the first page and the run refuses
to measure if it does not match. The reverse mistake is the quiet one: a sweep that lost the
flag would report a clean app in a paragraph that reads exactly like a true one.

### What a target's size is here

Not the element's box: the region a tap reaches it from. Three things separate the two, and
all three are in this app.

- **An overlay or a pseudo-element** stretching past the box, which is how a 14 px mark is
  given 36 px of tap without moving a pixel of the line it sits in.
- **A `<label>`**, which activates its control from anywhere on itself: the control can be a
  1 px `sr-only` input and the target is the whole label.
- **Something on top of it**, which takes the tap instead.

So the size is hit-tested: from the centre outward, as far as `elementFromPoint` still
answers with the element, a descendant of it, or a label bound to it. `elementFromPoint` only
answers inside the viewport, so the page is walked down a screenful at a time and each
element is measured on the first screen that holds it whole. What no screenful caught is then
centred and probed there, one target at a time. What even that cannot bring into view whole
— a row inside a horizontal scroller, mostly — is measured on its box alone and counted
apart: that figure is a floor on the truth, never an overstatement.

What the sweep counts as a target is anything focusable or clickable, which is a proxy and
not the definition: WCAG calls a target a region that **accepts a pointer action**, and a
focusable thing that answers no pointer is not one. This app has ten of them: recharts makes
every chart a `<svg role="application" tabindex=0>`, and a trend sparkline of 96 × 28 is
under the floor on its box alone. Only a measurement settles that kind of line, and it is not
a measurement this tool can take: what a tap does has to be tried. Tried on those charts,
nothing opens, nothing navigates, no text changes, and the whole of the effect is a
`recharts-active-dot` of 4 px carrying nothing, since they carry no `Tooltip`. They therefore
carry `pointer-events-none`, which stops them accepting a pointer and leaves focus and the
accessible name alone, rather than being grown to 36 px. The reverse proxy error exists too:
a legend row lit by `useActiveSegment` answers a tap through its hover without being
focusable, so those rows carry `data-segment` and are counted as targets.

The page is walked down **twice**, and the first pass asks for 36 px of room on every side of
the box rather than for the box alone. Outside the viewport `elementFromPoint` answers
`null`, which the walk cannot tell apart from "something else is there", so a mark measured
two pixels below the top of the screen reads 45 × 36 and comes back a defect where the same
mark reads 46 everywhere else. The second pass **centres** each target the first left, with
`scrollIntoView`, which is the most room the document can give it — the same thing the
overlay mode does for every target, and for the same reason. It used to take whatever scroll
position the walk happened to end on, and that made a reading depend on the height of the
page _above_ the target: measured on 2026-08-19, the "Grouper par type" switch of
`/<catégorie>` at 820 × 1180 has a 46 × 45 tap square and came back 45 × 41 and
a defect, on a page whose rows had been shortened somewhere above it. An element taller
than a
screen still has no pass that can give it the margin, and its reading is a floor on the truth
either way.

### Reading the report

**`PAGES NEVER MEASURED`** first, as always: the only section that says what the run does
not know.

**`TARGETS UNDER 36px`** is the finding, grouped by component, with the smallest reading of
each and the distance to its nearest neighbour. That distance is not decoration: WCAG 2.5.8
lets an undersized target pass when nothing else is within a finger of it, and a lone control
in a corner and one in a row of five are not the same risk under any floor.

**`TARGETS SOMETHING ELSE TAKES THE TAP FOR`** is the other half of "everything that can be
clicked can be reached": a target of the right size whose own centre answers with another
element is as unusable as one too small, and no size measurement says so. It is also the
check that keeps the pseudo-element trick honest — a 36 px square of tap around a 14 px mark
is only free if it takes nothing from the control beside it.

A control **scrolled out of an inner scroller** is not in this section, and getting that
wrong is easy: the operations list on the phone is two hundred records inside a
`max-h-[32rem] overflow-y-auto`, so the centre of a record fifty rows down answers with the
card's own footer — an element beside the scroller, not an ancestor of the control and not
on top of it. Nothing is drawn there at all. So the rule is the ancestor chain: if any
ancestor that clips does not contain the point, the control is clipped rather than covered,
and it is measured on its box alone like anything else that never came fully into view.

**`EXEMPTIONS THE MARKUP CLAIMS`** prints every `data-touch-exempt` the run walked past, with
the reason written on it. WCAG 2.5.5 excuses a control whose function another control on the
same page offers at full size — a stepper beside a number field is the shape of it — and
that is a fact about a _pair_ of controls which no sweep can read off one of them. So the app
claims it, in the markup, in a sentence; the sweep prints every claim rather than swallowing
it, and `touchFloor.test.ts` refuses a claim of fewer than five words.

What is left out and counted at the end: inactive controls (`disabled`, `aria-disabled`,
inside `inert`), `pointer-events: none`, elements drawn nowhere, and targets inline in a
sentence — a link inside a paragraph is as tall as its line, and both target-size criteria
exempt it by name rather than push the words of the paragraph apart.

**"Inline in a sentence" takes three conditions.** Inline display is the obvious one and it
is almost useless alone: a Tailwind button is `inline-flex`, so every icon button in this
app answers yes. "The block it sits in holds
words that are not its own" is the second, and it is not enough either, because the block of
a button in a card header is the header and a header holds a title. Between them they
exempted six of the eight controls of the page this sweep is proven on, planted defect
included. The third is what _in a sentence_ means: a non-empty text node beside the target,
in its own inline formatting context, up to that block. A link in a paragraph has one; a
button in a flex row of elements has none. And the question is asked of the `<label>` when
there is one, since the label is then the target: a checkbox is `inline-block` with the
words of its own label right beside it, and asking the control would exempt every
`<label><input> …` in the app while the region a finger lands on is the whole label.

**A closed drawer is not in the report** — unless the run opened it. At 390 px the whole
navigation is off-canvas: its links are 0 by 0 and its panel is `pointer-events: none`, so
they are counted as drawn nowhere and measured on the tablet instead, where the rail is on
screen. The same holds for every menu and dialog that nobody has opened, which is what the
mode below is for.

### What a click opens: `OVERLAYS=1`

`OVERLAYS=1 pnpm touch:overlays` presses the controls of each route instead of reading the
page at rest, and measures the targets of whatever appears on top. A dialog that is not open
draws nothing and is counted as an element drawn nowhere, so its close cross, its dropdown
entries and its switches — exactly the shape of control that is drawn at icon size — are in
no line of the report otherwise. The pressing is `tools/lib/badlen-overlays.mjs`, shared
with `dialogs.mjs`, `contrast.mjs`, `a11y.mjs` and `keyboard.mjs`, so they all open the
same panels the same way; that file's header says what it does and does not press (never
"Supprimer", never "Déconnexion").

Inside a panel the collection is bounded to the panel, while the hit test stays a question
asked of the whole document: what takes a tap at a point is whatever is painted there.

**A panel is not walked down in screenfuls, because a panel is not the page.** A fixed
dialog does not move when the document scrolls, and a dialog that locks the body's scroll
answers no scroll at all: the screenful walk left 61 of the 82 targets of the panels of
`/lignes` never fully in view, and a target measured on its box alone reads short
wherever a pseudo-element gives it its tap square. So each target is centred with
`scrollIntoView`, which scrolls whatever really scrolls around it — the panel's own
`overflow-y-auto`, or the document when the panel rides with it. What neither can bring into
view stays in the box-alone count, which is a floor on the truth like every other unprobed
reading.

`WHAT WAS OPENED` at the end of the report is the only line that tells a panel with nothing
to report from a panel nobody opened. The panel a finding was measured in is part of the
grouping key and printed with it: the same close cross drawn in two dialogs is two
components to fix.

Proven on a hand-written page whose panel is in the document all along and merely un-hidden
on click, carrying a 24 px icon button, a 30 px button under an overlay, a 20 px button
cushioned to 50 px by an `::after`, a 46 px button, a disabled 24 px one, a short link
inside a sentence and a checkbox in a 60 px label. It names the first two, and only those:
the cushioned one passes on its hit area, the disabled one and the link are counted as
exemptions, and the checkbox is measured on its label. The same page measured without
`OVERLAYS=1` reports nothing at all, which is the blind spot this mode closes.

## `keyboard.mjs` — every page walked with `Tab` and nothing else

Walks each route from the top of the document to the end of it, one real `Tab` press at a
time, and reports six things about the stops: the ones where taking focus changes nothing
on screen, the ones drawn nowhere a visitor can see, the ones behind something else, the
walks that cannot get out of where they went, the stops the walk reaches before the page
reads them, and the elements the DOM offers to a tab that no tab ever reached. Then one
thing that is about no stop at all: the controls a mouse can press and no `Tab` can reach.

The other sweeps measure a page at rest, which is why none of them can answer any of
those. This one is also the only one where the _browser_ decides the order: sequential
focus navigation skips a `tabindex="-1"`, an `inert` subtree, a `visibility: hidden`, a box
of no size, a `disabled` and a closed `<details>`, and obeys a positive `tabindex` before
everything else. The DOM list is used for exactly one thing here — naming what the walk
never reached.

### Running it

```sh
docker run --rm --network host \
  -v "$PWD:$PWD" -w "$PWD" \
  -e BASE=http://localhost:5173 \
  -e OUT_DIR=/tmp/keyboard \
  -e CHROMIUM_PATH=/ms-playwright/chromium-1234/chrome-linux64/chrome \
  mcr.microsoft.com/playwright:v1.62.0-noble \
  node tools/keyboard.mjs
```

One thing no run of any sweep sees: a control the demo account draws behind its read-only
veil. That veil is `[inert]`, which is the right answer and is skipped everywhere here. So a
control only a real account reaches, and the import control above is one, is measured only by
a run signed in as one through `BADLEN_USER` and `BADLEN_PASSWORD`. A demo-seeded run is silent about it however broken it is.

Without Docker, `BASE=http://localhost:5173 pnpm keyboard`. `BASE`, `ROUTES`, `WIDTH`,
`HEIGHT`, `OUT_DIR`, `CHROMIUM_PATH`, `CONTENT_TIMEOUT`, `BADLEN_USER` and
`BADLEN_PASSWORD` mean what they mean in the sweeps above. One is its own: `MAX_STOPS`
(1 500), the ceiling on a single walk. A route that hits it is printed under
`WALKS CUT SHORT`, because a walk that stopped early and a walk that finished otherwise
print the same clean lines, and its unreached controls are then not a finding either, for
the reason `OVERLAYS=1` below gives.

### How "the focus is visible" is measured

Not by looking for an `outline`. A focus ring in this app can be an outline, a
`box-shadow`, a background change, an empty `::after`, something a parent draws with
`focus-within` or something a child draws with `group-focus-visible`; asking for one
property would report all the other shapes as defects.

So the question asked is the weakest one that is still a fact, and it is asked of the
pixels: **does anything at all change**. The stop is photographed focused, blurred,
photographed again, and handed its focus back; two identical images are a focus indicator
that does not exist (WCAG 2.4.7). It cannot say a ring is _good enough_ — 3:1 against its
surroundings is `contrast.mjs`'s business — only that there is one.

Comparing computed styles instead, however deeply the element, its ancestors, its
descendants and their pseudo-elements are hashed, answers a different question here.
Tailwind v4 writes `outline-none` as `--tw-outline-style: none` over a registered property
whose initial value is `solid`: taking focus changes a custom property, paints nothing, and
every style hash of every stop differs. **A style that changes is not a pixel that
changes**, and only one of the two is the criterion.

The blur happens between the two shots, in the same task, rather than in a second pass over
the page: between two passes React re-renders, a query answers and a number changes, and a
difference found that way says nothing about focus.

Two frames of the same component per route (`PHOTOS_PER_SIGNATURE`) and no more: whether a
ring exists is a fact about a component, and the operations table is two hundred rows of
the same four controls.

### Reading the report

**`PAGES NEVER WALKED`** and **`WALKS CUT SHORT`** first: the two sections that say what
the run does not know.

**`STOPS WHERE TAKING FOCUS CHANGES NOTHING ON SCREEN`** is the two photographs above,
identical. The shape to look for is a field asking for its ring with
`focus:border-brand focus:outline-none`: the border half is dead here (an unlayered rule in
`index.css` beats every border-colour utility) and the outline half works, so the browser's
own ring is removed and nothing replaces it.

**`STOPS DRAWN NOWHERE A VISITOR CAN SEE`** is a stop whose box is empty or entirely
outside the viewport _after_ the browser has scrolled to it. **`STOPS BEHIND SOMETHING
ELSE`** is WCAG 2.4.11: every point of its visible box answers with another element. An
ancestor answering is a scroller clipping it and not an overlay, which is the distinction
the touch sweep makes.

**`KEYBOARD TRAPS AND DEAD ENDS`** is a walk that returned to a stop it had already visited
before reaching the end of the document, or a `Tab` that left focus where it was. Coming
back to the _first_ stop is not a finding: that is a document with no browser chrome
cycling, which is how every clean route ends here.

**`STOPS THE WALK REACHES BEFORE WHAT THE PAGE READS FIRST`** compares each stop with the
previous one through `compareDocumentPosition`, which is the reading-order question asked
exactly, and prints every positive `tabindex` beside it.

**`FOCUSABLE IN THE DOM, NEVER REACHED BY A TAB`** is the other half of a trap: what a
mouse can click and a keyboard cannot get to. Only elements still drawn at the end of the
walk are counted, so a row that React unmounted mid-walk is not a finding.

**`CONTROLS A MOUSE CAN PRESS AND A TAB CANNOT REACH`** is the only section not read from
the walk, and the reason is the blind spot it closes: every line above is about something
that took focus, so a control that takes none appears nowhere and the report reads clean.
The import control of `/reglages/donnees` was that: a `<label>` around an
`<input type="file">` in Tailwind's `hidden`, which is `display: none`. Sixty tab presses
never found it; this sweep had nothing to find.

Two shapes are read from the DOM instead. A **`<label>` whose control no `Tab` reaches**,
since clicking a label activates its control whatever it wraps: `sr-only` rather than
`hidden` is the whole difference, one leaving the input a pixel wide and reachable and the
other taking it out of the page. And a **click handler on an element with neither a role
nor a tabindex** that draws a pointer cursor, which is a button only a mouse knows about.
Nothing `[inert]`, disabled or undrawn is asked, the cursor is what separates this app's
markup from its charts (every recharts wrapper carries an onClick of the library's own and
draws an arrow), and a `tabindex="-1"` is read as a decision somebody wrote down:
without that last line the question answers 148 elements over 62 routes, every one of them
a roving tabindex doing its job (eight `role="tab"` lists, the `+`/`-` of the number
spinners, a password reveal). The handler is read from React's own `__reactProps$<random>`
on the host node, because React dispatches every click from the root container and the
element carries no `onclick`; the count of nodes carrying React props is printed beside the
section so that a reading of zero cannot pass for a clean page.

### What a click opens: `OVERLAYS=1`

`OVERLAYS=1 pnpm keyboard:overlays` presses the controls of each route instead of reading
the page, with the same shared walk as the sweeps above (`lib/badlen-overlays.mjs`),
and asks the same six questions of the panel that appeared, its stops only. Whether focus
is _held_ inside an open dialog, whether `Escape` closes it and whether the trigger gets
its focus back stay `dialogs.mjs`'s questions; this mode asks the one that sweep never
asks: **once inside, can a visitor see where they are.**

Four variables of its own, all shared with the other overlay modes: `OPEN_WAIT` (350 ms, a ceiling: the walk goes on as soon as the panel has settled),
`MAX_CANDIDATES` (80 controls pressed per route), `TRIES_PER_SIGNATURE` (2 routes before a
control that has opened nothing is dropped) and `MAX_PANEL_STOPS` (60, the ceiling on one
panel's walk). The report goes to `keyboard-overlays.json`, and the panel a stop was walked
in is part of its grouping key: the same close cross drawn in two dialogs is two components
to fix.

Two things are done differently inside a panel, and the panel forces both:

- **The second photograph moves focus, it does not blur.** The home-made dropdown closes
  when focus leaves it, which is deliberate and not a bug to work around: a `blur()`
  between the two shots photographs the page where the list used to be and calls every
  option's ring visible. So focus goes to another control of the same panel, at least
  24 px clear of the frame being photographed (a ring is drawn _outside_ its control, so a
  neighbour 8 px away lights up in the picture), or else to the panel itself, lent a
  `tabindex="-1"` for the length of one shot. Only when both fail is it a `blur()`, and the
  walk then checks whether the panel survived it and stops rather than trusting the picture
  (`PANELS THE MEASUREMENT ITSELF CLOSED`).
- **The panel itself is walked over, not photographed.** The eight dialogs take focus on
  open through `DialogShell`, on a container carrying `tabindex="-1"` so a screen reader
  reads its name. It is not a control anyone tabs to, and asking it for a focus ring would
  report the hook that fixed the keyboard as eight defects.

The walk ends the moment a `Tab` leaves the panel or comes back to a stop it has already
seen. Neither is a finding here: a modal that cycles is a modal doing its job, and a
dropdown that lets a `Tab` out and closes behind it is the shape it was given.

Proven on a hand-written page carrying four panels: a dialog that does everything right, a
dialog holding a button with no ring at all, one drawn at `left: -9999px`, one under a
cover and one its own trap never reaches, a three-option list whose last option has no
ring, and a one-option list. It names the five planted defects in the five right sections
and leaves the good dialog and the good options out of all of them. The stop focus is
already on is read before any `Tab` is pressed: pressing first leaves the **first** option
of every dropdown unmeasured, and a one-option list unmeasured entirely.

Proven a second time against the app itself, because a probe page proves the tool and not
the reading of a real panel: `style={{ outline: 'none' }}` on the Cancel button of
`goals/ConfirmDialog.tsx` comes back as one component, in the right dialog, on `/objectifs`;
removed, the same run is clean again.

**A ceiling is not a finding.** `MAX_PANEL_STOPS` defaults to 60 and the two category lists
of this app are 107 options long, so the options a walk is stopped before reaching would
otherwise be filed as options a `Tab` cannot reach. A walk that was cut short no longer
answers that question at all, in either mode, and the panel is named under
`PANELS CUT SHORT`.

### What it cannot see, and how it was proved

Without `OVERLAYS=1`: a dialog that is not open and a menu that is closed, and therefore
the two questions those ask: whether focus is held inside them while they are open, and
whether it is handed back to the trigger when they close. That walk never activates
anything.

An indicator drawn more than twelve pixels away from the stop and from whatever label
activates it: the photograph is framed on the control.

A text field holding a value, whose focus draws nothing of its own. Tabbing into one selects
its text, and that highlight is a change on screen — the browser's, not the app's. The
blinking caret is suppressed for the photographs (two shots 500 ms apart would differ by the
phase of a blink), the selection is not.

A clean report from an unproven sweep is the failure mode that matters here, so this one is
pointed at a hand-written page carrying one planted defect of each kind: a button with
`:focus { outline: none }` and nothing else, a button that removes
its ring the way Tailwind v4 does (a registered custom property that changes and paints
nothing), a button under a fixed banner, a button at `left: -9999px`, a `tabindex="1"` at
the end of the document, and a field whose `keydown` handler swallows every `Tab`. It names
all six, puts the two buttons after the trap under `NEVER REACHED BY A TAB`, and leaves the
ordinary controls of the same page alone. The page is taller than a screen on purpose,
which is the second measurement bug below.

### The two things it had to learn

- **The frame of a photograph is in page coordinates.** `Page.captureScreenshot` counts its
  clip from the corner of the _document_ and `getBoundingClientRect` answers from the corner
  of the _viewport_: handing one to the other photographs, twice and identically, a region
  the walk has already scrolled past. Everything below the first screenful reads as a stop
  whose focus changes nothing.
- **A radio group is one tab stop, not one per radio.** The tab order holds the checked
  radio, or the first when none is, and the arrow keys move within the group. Listing them
  all as focusable turns a correctly built group into a "never reached by a tab" finding,
  which is what the sealed-backup radio of `/reglages/donnees` would be.

## `privacy.mjs` — every page with the amounts switch armed

Walks every route with the privacy switch on and reads back whatever is still drawn as a
euro amount. The switch exists so the holder can show their screen without showing their
money, and a screen is the only thing that can prove it: a unit test asserts one figure is
masked and stays green on the day a tile is added beside it without the rule.

It exists because that is what happened. Four screens were found leaking by eye on
screenshots on 2026-09-20 — `/evolution`, `/performance`, `/conseils` and `/projections`,
two of them with a correctly masked tile right beside the leak — and were still leaking
twenty-four days later. In one pass this sweep confirmed a fifth that had been noted and
never checked (`/outils/monte-carlo`, the line under the withdrawal slider) and found two
nobody had named: the by-age column of `/projections`, and the note between two typed
salaries on `/outils/salaire-et-inflation`, whose result column is masked whole.

### Running it

```sh
docker run --rm --network host \
  -v "$PWD:$PWD" -w "$PWD" \
  -e BASE=http://localhost:5173 \
  -e OUT_DIR=/tmp/privacy \
  -e CHROMIUM_PATH=/ms-playwright/chromium-1234/chrome-linux64/chrome \
  mcr.microsoft.com/playwright:v1.62.0-noble \
  node tools/privacy.mjs
```

Without Docker, `BASE=http://localhost:5173 pnpm privacy`. One page load per route, so the
whole app takes a few minutes. `BASE`, `ROUTES`, `OUT_DIR`, `CHROMIUM_PATH`,
`CONTENT_TIMEOUT`, `BADLEN_USER` and `BADLEN_PASSWORD` mean what they mean in the sweeps
above. It has no variables of its own.

**The switch is armed in storage, not clicked.** `badlen:pref:hideAmounts` is written by an
init script before the first paint, which is where the preferences module seeds itself from
synchronously; the server's answer then only overwrites the keys it actually holds, so a
reader who never set this one keeps it. Clicking the toggle instead would write the choice to
the account, where it would outlive the run.

### What counts as an amount

`maskAmountsIn`, the shared function `MoneyText` itself calls, which derives the shape of an
amount from the very formatter that wrote it. Nothing in the sweep describes one: a pattern
written for French matches nothing in English, and the run would then report a clean app for
ever in the other language.

### Reading the report, which comes in two sections

Not every euro on screen is the reader's. The calculators under `/outils` compute from
figures the reader types into them, the course and the glossary quote published ceilings
(the Livret A at 22 950 €), and the palette preview of `/reglages/apparence` draws an
invented fortune. Masking those would empty the pages of their meaning and buy no privacy.

What tells them apart is the page itself rather than a list in here that would stop
following: a page already drawing the mask somewhere has taken the switch into account, so a
figure it leaves in clear is the inconsistency an eye catches first. That is the first
section, and it is the one to act on. The second holds the pages that mask nothing at all —
read it rather than trust it, since a new page that forgot the rule entirely lands there too.

Percentages are in neither section. The mode lets them through by construction, which is a
product question nobody has settled, and the ratio beside a masked amount is often the whole
point of the tile.

## `showcase.mjs` — the product's own screens, photographed

```sh
BASE=http://localhost:3047 pnpm showcase              # the whole set
BASE=http://localhost:3047 pnpm showcase dashboard    # one or more screens by name
```

Walks a list of screens named in the script, on a running instance signed in as the
**demonstration** account, and writes one image per entry into `docs/showcase/<language>/`.
Twenty-one whole screens and twenty-four frames, a few minutes.

It is the only tool in this directory that writes something the project ships, and the
reason it exists is that the alternative does not keep: images taken by hand go stale the
day a screen changes, and nothing fails when they do. An image that promises a product
which no longer exists does more harm than no image at all, so retaking the set is a
command.

### Why the demonstration account

Its data is synthetic, so no real holding and no real balance reaches an image that ends up
on a public page. It covers sixteen years of history, which is what fills the curves these
screens exist to draw. And it is steady: `apps/api/src/demo/demo-model.ts` derives every
figure from the _age_ of a day rather than from the calendar, and the instance re-anchors
the account to today at each start, so the same screen taken a week later carries the same
amounts and the same shapes — only the dates written along the axes have moved.

That is the honest extent of "reproducible" here. What the tool itself holds still is the
framing (one viewport, one pixel density, one palette, one language, one set of stored
preferences, `reducedMotion`, a stated time zone) and the moment: nothing is photographed
until the page has stopped drawing. Preferences are seeded in `localStorage` and then
_asserted_ on the page, never written to the account, where they would outlive the run.

### A blank image cannot be written

A screen that fails to load does not fail loudly: React draws an error boundary, or
nothing, and the capture succeeds all the same. Two guards stand against that, one before
the shutter and one after.

Before, `waitForContent` (shared with the four sweeps) refuses a page still showing
skeletons, still announcing itself busy, showing the route's error boundary, or whose text
has not settled. After, the image is decoded in the browser that took it and measured: one
holding fewer than `MIN_COLOURS` distinct colours, or in which one colour covers more than
`MAX_DOMINANCE` of the sampled pixels, is a photograph of nothing. Both numbers are printed
for every screen, so the margin each one passes by is visible rather than assumed; an
ordinary page of this app comes in around 500 colours with its ground covering half of it.

A refused screen writes no file **and deletes the file a previous run left under its name**,
because a set that silently keeps yesterday's image for the one screen that broke today
reads exactly like a set that was taken whole. The run then ends on a non-zero status
naming every screen it refused.

The fonts are proved the same way, and for the same reason: the app self-hosts IBM Plex
Sans (text and figures) and JetBrains Mono (codes), and a `@font-face` whose file never
arrives is not replaced by a same-named local font — the page falls through to `system-ui`
and to whatever fontconfig calls `monospace`, which looks plausible and is wrong. So every capture asks the browser,
through CDP, which face actually drew the glyphs on screen, and a substitution fails the
screen instead of being written to disk.

### A frame, rather than a whole window

Seven of the twenty-six entries are of a _part_ of a screen: one card, one chart, one grid
of four, with the sidebar and the top bar outside the picture. They exist because of where
this set lost its legibility, which is neither the capture nor the encoder: a 1440-wide
window drawn 720 wide on a page is halved, and every figure in it then arrives with half
the detail it was drawn with. Measured against a x4 capture resampled once, at the size the
showcase actually draws these images: a x3 capture buys 0.6 dB, dropping the browser's own
WebP pass buys 1.2 dB, and raising either quality buys nothing at all — while the frames
are drawn 1.2 to 1.9 times larger than the same thing inside a whole window, and arrive
with more pixels than the page has room for rather than fewer.

A frame names the box it is of by shape rather than by what is written in it — `Card` in
`apps/web/src/components/ui.tsx` draws one pair of classes and every card comes from it —
because the set is taken in whichever language `UI_LANG` names, and a frame written against
a French heading would silently photograph the wrong card on the English run. An index into
a page is still a guess about a layout, so every frame declares the width it was written
for: a frame that has slid onto another card is refused rather than written, the same way a
blank screen is. Its density follows from that width, so a narrow frame is captured at x3
or x4 and is never enlarged by the page.

Whole screens stay. A page that has to say where the reader is needs the shell in it, and
the hero of both showcase dressings is one. Frames are an addition to that set.

### Weight, and the format

WebP by default, encoded by the browser that took the capture. A screenshot of this
interface is flat areas and thin text, which is what WebP is good at: the twenty-six images
weigh about 3.6 MB in all, where the raw PNGs would be three times that, and
it needs neither `pngquant` nor `oxipng` — neither of which is installed on this machine or
in the Playwright image. `FORMAT=png` writes the raw PNG instead. Every image's weight and
the total are printed at the end of the run.

### Where the images go

`docs/showcase/<language>/`, beside `docs/screenshots/` and never inside it: that directory
is the README's set, taken by `apps/web/scripts/screenshots.mjs` in English. The line
between the two is drawn now: `docs/screenshots/` holds the six
pictures the README shows and that recipe takes no more than those unless a shot is named,
and everything else the world is shown comes from here, in both languages, for the gallery
at `/docs/screens/`.

Two files sit beside the images, both merged rather than rewritten so that naming screens
on the command line leaves the rest alone: `frames.json`, the width in css pixels each
image is of, which the page drawing one has no way to work out, and `taken.json`, the
moment each was taken, which
[`showcase-status.mjs`](#showcase-statusmjs--which-captures-are-older-than-their-screen)
holds against the screens.

### The language is two decisions, not one

`UI_LANG` is the interface. The **data** is the other half, and it is decided when the
demonstration account is seeded: `DEMO_SEED_LOCALE=en` on the instance you photograph, so
its categories, accounts, operations and goals carry English names. Without it the English
set is a French ledger under an English interface, which is what `docs/showcase/en/` held
until 2026-10-14 -- `Loyer studio`, `Vie quotidienne`, `Logement` on every screen that
shows data. An account is seeded once, so the variable has to be set before the first boot
against an empty database, or with `DEMO_RESEED=true` against an existing one.

### Running it in the image

The host has no browser libraries, so the run goes through the pinned Playwright image, the
way the sweeps do:

```sh
docker run --rm --network host --user "$(id -u):$(id -g)" -e HOME=/tmp \
  -v "$PWD:$PWD" -w "$PWD" \
  -e BASE=http://localhost:3047 \
  -e UI_LANG=en \
  -e CHROMIUM_PATH=/ms-playwright/chromium-1243/chrome-linux64/chrome \
  mcr.microsoft.com/playwright:v1.63.0-noble \
  node tools/showcase.mjs
```

`--user` is what makes the images land owned by you rather than by root.

| Variable                         | Default                   | What it is                                                                  |
| -------------------------------- | ------------------------- | --------------------------------------------------------------------------- |
| `BASE`                           | `http://localhost:5173`   | The instance to photograph. Any address; there is none in the file.         |
| `UI_LANG`                        | `fr`                      | The language of the interface. Not `LANG`, which the shell already sets.    |
| `THEME`, `SKIN`                  | `dark`, `badlen`          | Appearance and palette, as `ThemeProvider` stores them.                     |
| `WIDTH`, `HEIGHT`                | `1440`, `960`             | The desktop frame. Under 910 high the sidebar is cut across a word.         |
| `SCALE`                          | `2`                       | Pixels per CSS pixel. One halves the weight and the definition.             |
| `FRAME_WIDTH`, `FRAME_MAX_SCALE` | `1800`, `4`               | How wide a framed part is captured, and the density ceiling it may ask for. |
| `FORMAT`, `QUALITY`              | `webp`, `0.9`             | `png` writes the raw capture instead, and ignores the quality.              |
| `OUT_DIR`                        | `docs/showcase/<UI_LANG>` | Where the images land.                                                      |
| `MIN_COLOURS`, `MAX_DOMINANCE`   | `64`, `0.97`              | What tells an image of a screen from an image of nothing.                   |
| `CONTENT_TIMEOUT`                | `20000`                   | How long a screen gets to show real content before it is refused.           |
| `CHROMIUM_PATH`                  | Playwright's own browser  | A browser binary, when you need a specific one.                             |
| `BADLEN_USER`, `BADLEN_PASSWORD` | `demo`, `demo`            | The account it signs in as.                                                 |

### What it cannot do

It photographs screens at rest. A dialog nobody opened, a menu nobody pressed and a tooltip
nobody hovered are in no image, and adding one means adding a `prepare` to its entry in
`SHOTS` — which is the same shape of thing the README recipe does for the account sheet it
reaches by clicking a row, since the account ids are minted by the seed and hold on one
database only.
