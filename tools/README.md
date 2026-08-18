# Tools

Things you run against a live instance when you want to know something. None of them is
part of `pnpm test`: each needs a server that is up and takes minutes, which is the
opposite of what a test suite is for.

`live-suites.mjs` is the exception worth reading first: it is not a measurement, it is
the half of the gate `pnpm test` silently skips.

## `live-suites.mjs` — the live suites, the way CI runs them

```sh
PG_PORT=55613 pnpm live     # a free port of your own, never 5432/5173/3001
```

Starts a postgres container of its own, runs every `apps/api/src/**/*.live.test.ts`, and
removes the container. About a minute. `KEEP=1` leaves the container up.

Why it exists: those suites open `LIVE_DB_URL` themselves and call `describe.skipIf` when
it is unset, so `pnpm test` reports them as skipped and says nothing further. A red one
therefore stays green on this machine until CI says otherwise, and it has twice: once a
suite that ran in no job at all for 81 commits, once an expectation a change had made
stale, found on a push rather than before it. Both times the arrangement existed only in
`.github/workflows/ci.yml`, and rebuilding it by hand cost more than pushing and waiting.

It mirrors that job rather than approximating it: one server and three databases, the
file list found on disk instead of written down, `--no-file-parallelism` because two of
the files hold wall-clock budgets, and `src/data-io/roundtrip.live.test.ts` invoked twice
into two databases, since its seeding and restoring phases both create the same unique
email and cannot share one.

The container is not negotiable, and that is the one design decision worth knowing: the
roundtrip needs databases that have never seen its account, `prisma migrate reset` refuses
to run unattended under prisma 7, and this repository depends on no `psql`. A fresh
container is empty by construction and costs about five seconds. `badlen-db-dev` and the
running instance's ports are refused in the script rather than in a comment.

| Variable  | Default                 | What it is                                  |
| --------- | ----------------------- | ------------------------------------------- |
| `PG_PORT` | none, and required      | The host port for this run's own postgres.  |
| `PG_NAME` | `badlen-db-live-<port>` | The container name, if you want another.    |
| `KEEP`    | unset                   | `1` leaves the container up to look inside. |

## `roundtrip.mjs` — the reader's own backup, taken and given back

```sh
node tools/roundtrip.mjs \
  --db 'postgresql://ar:ar@127.0.0.1:55440/ar?schema=public' \
  --api http://127.0.0.1:3055/api \
  --user someone@example.test --password '...' \
  --scope full --label demo
```

Signs in, takes `GET /api/data/export`, registers a reader who has never existed,
restores the file into them with `POST /api/data/import`, and then counts both readers in
the database. Exit code 0 means every gap was zero. About twenty seconds on a base with
5 000 operations.

The point is the census, and it is not the one next door in
`apps/api/src/data-io/roundtrip.live.test.ts`. That suite calls `DataIoService` in
process and compares a list of columns typed by hand, which is why `iban`, `bic`,
`contributionsEur`, `contributionsStatedAt` and `changeKind` could all be lost without it
going red: a column nobody wrote into the list is a column nobody compares. Here the list
comes out of `schema.prisma`, and a column that is on neither `NOT_COMPARED` nor the
compared set stops the run before it measures anything. It also compares the whole
instant of every date rather than the day, which is how the trade dates were found coming
back at midnight.

It never destroys anything. A restore merges into whoever is signed in, so the target is
a reader registered for the run: an account nobody has touched is the empty instance the
comparison needs, and getting one costs a registration rather than a wipe.

`EXPECTATION` at the top of the file is the other half of the promise, and it is the
inventory of what a backup does not hold, kept as an assertion rather than as a
paragraph: `carried` has to come back whole, `never` has to come back empty, `scope` is
carried at `full` only, `sealed` only under a passphrase. A table that comes back when it
was not entitled to fails the run exactly like one that comes back short.

| Flag           | Default                       | What it is                                           |
| -------------- | ----------------------------- | ---------------------------------------------------- |
| `--db`         | `DATABASE_URL`                | The database both readers live in.                   |
| `--api`        | `http://127.0.0.1:3055/api`   | The API of your own instance, never 3001.            |
| `--user`       | none, and required            | The reader whose backup is being taken.              |
| `--password`   | none, and required            | Their password, on your copy.                        |
| `--scope`      | `full`                        | `full` or `personal`.                                |
| `--passphrase` | none                          | Set it to take and restore a sealed file.            |
| `--totp`       | none                          | The base32 secret, when the reader has a 2nd factor. |
| `--twice`      | unset                         | Restores the same file a second time and re-counts.  |
| `--out`        | `/tmp/badlen-roundtrip-bench` | Where the file, both censuses and the gaps land.     |
| `--label`      | the user                      | Names the files, so several runs can share `--out`.  |

`--twice` answers the question a reader asks the day they click twice. A restore merges
rather than replaces, so the second landing has to leave them exactly where the first one
did; the second census is judged against the first, and a row that appears fails the run.

It needs `apps/api/dist` built, because it borrows the generated Prisma client the way
`inflate-transactions.mjs` does.

## `edge-fixtures.mjs` — a database built to hurt

```sh
node tools/edge-fixtures.mjs \
  --db 'postgresql://ar:ar@127.0.0.1:55440/ar?schema=public' \
  --api http://127.0.0.1:3055/api
```

Registers a reader and plants nineteen named cases into them, then prints the
`roundtrip.mjs` command that measures the lot: money at the widest and the narrowest its
columns allow, dates from 1900 to 2999 and one that is not midnight, labels carrying
accents, emoji, right-to-left script, a newline and a tab, a line with no lot behind it, a
lot with no price and one with no asset, an account nobody ever entered anything into, an
operation with no category, two accounts sharing a name, and an asset nothing points at.

It writes with the Prisma client and not through the create routes, and that is the point:
`@IsIn(ACCOUNT_TYPES)` and the DTOs are exactly what keeps some of these values out of an
ordinary database, while the export and the restore both read the database rather than a
DTO. A migration from another product puts rows in the same way.

`--replace` deletes that one reader, by id, before planting again. Nothing else is ever
removed, and it refuses `5432`, `5173` and `3001` like `inflate-transactions.mjs` does.

## `measure-transactions.mjs` — what the operations list costs

Walks the Transactions page up its own pagination ladder and reports, at each rung: the
elements the document holds, the JS heap, the listeners, how long "load the next ones"
takes to put rows on screen, what one frame of scrolling through the list's window costs
the main thread in CPU milliseconds, and what a whole-list re-render costs.

It answers one question: at how many rows does this page stop being affordable, and
which of its costs grows. It states facts and never a verdict.

### Three passes, three variables

`PHASE` picks which one runs, because they do not answer to the same thing and mixing them
in one table invites reading a volume effect into a row-count effect.

| `PHASE`    | What it measures                             | What its numbers depend on                    |
| ---------- | -------------------------------------------- | --------------------------------------------- |
| `ladder`   | Scrolling, the click, a whole-list re-render | The rows on screen. The database's size, not. |
| `load`     | The wait before the 200 first rows are there | The rows in the database, and the bundle.     |
| `interact` | A search and a filter, at each rung          | Both, and the pass separates them.            |

`load` does not walk the ladder on purpose: a reload takes the reader back to 200 rows
whatever they had asked for, the pagination living in the query and not in the address. Its
figures are page time, whose zero is the navigation, so they are the reader's own wait and
not the harness's round trips. It also reports whether the skeleton was drawn at all, which
on a local network it is not: `GhostPage` waits 200 ms and the list arrives sooner than
that once the chunk is in.

`interact` climbs once per measurement, which is why it is the slow pass. It has to: both
gestures are part of the react-query key, so either one throws the loaded list away and
answers with a fresh first page. The `fromFilteredMs` column is the same search repeated
from the 200 rows a filtered list holds, which is the request with the teardown taken out:
read the two columns together and you have the server's half and the page's half of one
number.

### Running it

The reader who owns 5 000 operations is the one worth measuring, and the seed holds 414,
so the recipe is a database of your own, inflated, with the production build served by
the API in one origin. Not `nest start --watch`, which serves stale code, and not the
Vite dev server, whose module graph is not what a reader downloads.

```sh
# A postgres of your own. Never badlen-db-dev, never 5432/5173/3001.
docker run -d --name badlen-db-<yours> -e POSTGRES_USER=sg -e POSTGRES_PASSWORD=sg \
  -e POSTGRES_DB=sg -p <your-port>:5432 postgres:16-alpine
# Point apps/api/.env at it, then migrate, and boot once with DEMO_SEED_ENABLED=true.
# Then fill the account to the volume you want to measure, with `inflate-transactions.mjs`
# below: TARGET=20000 pnpm inflate:transactions
pnpm --filter @badlen/web build && pnpm --filter @badlen/api build
# WEB_DIST=../web/dist, then `node dist/main.js` from apps/api.

docker run --rm --network host \
  -v /path/to/badlen:/badlen:ro \
  -e CHROMIUM_PATH=/ms-playwright/chromium-1234/chrome-linux64/chrome \
  -e BASE=http://localhost:<your-api-port> -e STEPS=1,3,5,13,26 \
  mcr.microsoft.com/playwright:v1.62.0-noble \
  node /badlen/tools/measure-transactions.mjs
```

| Variable                         | Default                  | What it is                                        |
| -------------------------------- | ------------------------ | ------------------------------------------------- |
| `BASE`                           | `http://localhost:5173`  | The instance to measure.                          |
| `PHASE`                          | `ladder`                 | `ladder`, `load` or `interact`. See above.        |
| `STEPS`                          | `1,3,5,13,26`            | The rungs, in pages of 200 rows already loaded.   |
| `PASSES`                         | `5`                      | Scroll passes per rung, or loads, for the spread. |
| `REPEATS`                        | `3`                      | Climbs per rung in `interact`, for the spread.    |
| `TERMS`                          | six merchant names       | The words a search looks for. They must differ.   |
| `TICKS`                          | `60`                     | Frames per pass.                                  |
| `UNTHROTTLED`                    | unset                    | `1` lifts Chromium's 60 Hz frame cap.             |
| `WIDTH`, `HEIGHT`                | `1280`, `900`            | The viewport. Under 52rem the page draws cards.   |
| `CHROMIUM_PATH`                  | Playwright's own browser | A browser binary, when you need a specific one.   |
| `BADLEN_USER`, `BADLEN_PASSWORD` | `demo`, `demo`           | The account to sign in as.                        |

`TERMS` has to name words the database actually carries, and no two of them the same: the
filters are the react-query key, so a word asked for twice is answered from memory and
measures nothing. The defaults are labels `inflate-transactions.mjs` writes.

### Reading the report

Compare two builds, never one against a number written down last month. This machine has
two cores and is rarely idle, so absolute durations move by a third between two runs at
different loads: measure both sides back to back in the same window, and take a timeout
under load as contention rather than as a regression.

#### The scroll column is CPU time, and a frame time is not

**Do not read a frame interval as a duration.** Measured on 2026-08-17 in the pinned
image: the same drive (60 `requestAnimationFrame` ticks, +400 px each) over a scroller of
5 000 plain `<div>` rows, which costs nothing to render, reads p50 16,7 ms on five passes
out of five, spread 0,0 ms. Headless Chromium paces `requestAnimationFrame` off a 60 Hz
fake vsync, so every frame interval it reports is a multiple of one 16,7 ms tick, and a
median of them cannot mean anything finer. That is why the same build read p50 32,8 ms
then 40,1 ms at 5 200 rows on 2026-08-15: both are two ticks with jitter, and the
difference was never a signal.

`cpuMs/frame` is the column that carries one. It is the delta of the CDP `ThreadTime`
counter across the drive, divided by the frames: the renderer main thread's own CPU time
for one frame of scrolling, in microsecond resolution and not quantised by anything. It
compares straight to the 16,7 ms a 60 Hz display allows a frame. `ticksPerFrame` is the
same drive read the other way, as vsync intervals consumed per frame delivered: 1,0 is
"kept up", 2,0 is "one frame in two". The two are independent and they agree.

**The floor of `cpuMs/frame`, measured the same night**, on scrollers of the same geometry
whose cost is known, five passes each:

| Rows in the scroller | Bare `<div>` rows     | Rows shaped like the real ones |
| -------------------- | --------------------- | ------------------------------ |
| 200                  | 0,50 ms (spread 0,14) | 0,70 ms (spread 0,32)          |
| 1 000                | 1,04 ms (spread 0,11) | 2,76 ms (spread 0,67)          |
| 5 000                | 1,77 ms (spread 0,31) | 4,97 ms (spread 1,41)          |
| 10 000               | 3,16 ms (spread 0,14) | 5,10 ms (spread 2,03)          |

So a plain DOM list is not free either: scrolling 10 000 trivial rows already costs 3 ms
of main thread. Subtract that floor before crediting anything to the framework. And note
what those spreads make possible: with the effect running from 3 to 42 ms across the
ladder and the spread of five passes under 1 ms, this instrument resolves the question
the frame-time median could not.

`UNTHROTTLED=1` exists for one purpose, proving the point above: with the frame cap
lifted, the trivial scroller's intervals drop to 6,6-7,8 ms, so the 16,7 ms was a ceiling
and not a cost. Leave it off for real measurements, a browser without a vsync not being
the browser the reader has.

**And the cost is not in the row's contents.** Measured on 2026-08-17 at 5 200 rows, by
hiding parts of the row with `visibility: hidden` so the scroller kept its height: the three
action buttons are worth 3,1 ms of the 25,0, the category box 1,0 ms, and a row reduced to
its date and its label still costs 20,9 ms. Whatever this column reports, it is the scroller
as a whole and not what a row draws, so lightening a row buys about a sixth of it at best.

#### The search and the filter settle on two signals, and need both

A gesture is over when its rows are on screen, and neither obvious signal says so alone.
The row count cannot: an answer is 200 rows and a rung of 200 rows is too. A tag on the
old rows cannot either, above about 1 200 rows: this filter's answer is drawn from rows the
reader has already loaded, React keeps their nodes under the same keys, and no untagged row
is ever created. A first run sat on that for two minutes per rung and called it unsettled.
The pass therefore watches the count _and_ the tag, and prints `# ... did not settle` rather
than a number it cannot stand behind. The search settles on the word showing up in the first
three rows, three and not one because an unfiltered list's own first row is a Carrefour row
once in forty.

The last lines report the whole taxonomy's option count, which is the page's own history:
it used to be mounted once per row, 81,6 % of the document, and now reads 2 per row until
the reader reaches for a box.

A row count that stops climbing before your last rung means the database ran out, and
the run says so instead of reporting the same rung twice.

## `inflate-transactions.mjs` — an account at a volume nobody owns yet

Fills an account with a plausible run of operations, up to a target count, so the bench
above has something to measure. It counts what is already there and adds the difference,
so asking twice for the same number is the second time a no-op, and it never deletes.

```sh
DATABASE_URL=postgresql://sg:sg@localhost:<your-port>/<db>?schema=public \
  TARGET=20000 pnpm inflate:transactions
```

| Variable       | Default           | What it is                                    |
| -------------- | ----------------- | --------------------------------------------- |
| `DATABASE_URL` | `apps/api/.env`   | The database to fill.                         |
| `TARGET`       | `20000`           | How many operations the account should hold.  |
| `EMAIL`        | `demo@badlen.app` | Whose account.                                |
| `YEARS`        | `12`              | How far back the run reaches from today.      |
| `SEED`         | `1`               | The PRNG seed, so two runs agree row for row. |

`5432`, `5173` and `3001` in the connection string are refused rather than warned about:
this writes, and the running instance holds real operations.

### Why it generates rather than copies

The recipe it replaces was thirteen SQL copies of the demonstration account's 414 rows,
each shifted thirty days back. That produces the right row count and the wrong page: the
whole list draws forty-three distinct labels, a search matches in multiples of thirteen,
and every filter selects a thirteenth of the table. A list is measured for what it draws,
so what it draws has to look like a statement. This writes a monthly spine (salary, rent,
loan, energy, subscriptions, insurance, the standing order to the PEA) and around it a
spread drawn from forty merchants, each with its own amount band and its own category out
of the seeded taxonomy. One row in six is left uncategorized, which is the cell the list
draws differently and what an imported statement actually looks like.

`searchText` is built by `transactionSearchText` from `@badlen/shared`, the function every
write path in the product uses, so a generated row answers the same search a hand-entered
one does. It follows that `packages/shared` has to be built first: this file imports the
compiled `dist` by path, the repository root declaring no dependency on the workspace
packages.

### Reading what it prints

The last line is the account after the run: the operation count, how many distinct labels
it draws, how many rows carry no category, the dates it spans and the density that comes
out of it. **Watch that density.** `YEARS` is fixed and the count is what you asked for,
so 50 000 operations over twelve years is 347 a month, which is eleven a day: a volume
that exists, but not on one household current account. Say the density next to the count
whenever you report a measurement taken on it, because a reader who never reaches that
density will never reach the row count either.

## `responsive.mjs` — the responsive sweep

Visits every page of a running Badlen at several widths and reports measurements: what
overflows, what is drawn outside its card, what text is clipped, which touch targets are
too small, which text is too small, which pages errored, and how tall each page is. It
signs in once as the seeded `demo` visitor and replays that session at every width.

It states facts and never a verdict, so its output is a starting point for a decision and
not the decision. Nothing here fails a build.

### Running it

Against a stack you have already started (`pnpm dev`), in the Playwright image that
matches the pinned Playwright version:

```sh
docker run --rm --network host \
  -v /path/to/badlen:/badlen:ro \
  -v /tmp/responsive:/out \
  -e BASE=http://localhost:5173 \
  -e OUT_DIR=/out \
  -e WIDTHS=390,768,1024 \
  mcr.microsoft.com/playwright:v1.62.0-noble \
  node /badlen/tools/responsive.mjs
```

The repo can be mounted read-only: the only thing it writes is the screenshots, and it
says so and carries on when `OUT_DIR` is not writable. `--network host` is what lets the
container reach a dev server on the host; point `BASE` at any other instance instead and
the network flag is not needed.

On a machine with the Chromium system libraries installed, the same run without Docker is:

```sh
BASE=http://localhost:5173 WIDTHS=390,768 pnpm responsive
```

| Variable                         | Default                  | What it is                                                                                 |
| -------------------------------- | ------------------------ | ------------------------------------------------------------------------------------------ |
| `BASE`                           | `http://localhost:5173`  | The instance to measure. Any address; there is none in the file.                           |
| `WIDTHS`                         | `390,430,768,1024`       | Which of the four viewports to visit, by width.                                            |
| `ROUTES`                         | the routes of `App.tsx`  | Comma-separated paths without the leading slash. Setting it also turns link discovery off. |
| `OUT_DIR`                        | `tools/responsive-out`   | Where the screenshots go. Git ignores the default.                                         |
| `CHROMIUM_PATH`                  | Playwright's own browser | A browser binary, when you need a specific one.                                            |
| `CONTENT_TIMEOUT`                | `20000`                  | How long a page gets to show real content before it is filed as unmeasured.                |
| `BADLEN_USER`, `BADLEN_PASSWORD` | `demo`, `demo`           | Only used on an instance with no demo button.                                              |

The default route list is the paths in `apps/web/src/App.tsx`, plus the addresses under
`/comptes` it discovers by following links, since those carry account ids that belong
to the seeded database. The discovered ones are printed before the sweep starts.

`/outils/:slug` is one route in `App.tsx` and eight pages to a reader, each around a chart
of its own, so the eight slugs are written out one by one (they live in
`components/tools/registry.tsx` and stay French). Only Monte-Carlo was listed at first, and
the other seven were in no sweep at all: a route that a router calls one page and a reader
calls eight has to be counted the reader's way.

### Reading the report

**`PAGES NEVER MEASURED`** comes first because it is the only section that says what the
run does _not_ know. Each line is a page whose content never appeared, with the reason
(skeletons still up, a "Chargement" placeholder, an empty `<main>`, text that never settled
within `CONTENT_TIMEOUT`, or the route's error boundary on screen), and under it whatever
that page complained about. **A page listed here is not a clean page.** Every other section
below is silent about it, and that silence means nothing. The screenshot named
`unmeasured-<page>-<width>.png` shows what the browser was looking at instead.

The error boundary earns its own reason because it is the failure that looks like success
from outside the browser: a stale bundle serves its document with HTTP 200 and its chunk
fails to import, so `curl` reports 200 while React draws "Une erreur est survenue". A
status-code check cannot see that, and neither can a measure that only asks whether there
is text on the page.

**`HORIZONTAL OVERFLOW`** is the document being wider than the viewport, with the widest
elements that reach past the edge and by how much. Elements an ancestor already clips are
left out: a `min-w-[52rem]` table inside a working scroller keeps its full rect and would
otherwise outrank the element actually widening the page. When the filter leaves nothing,
the overflow is reported without a culprit rather than with a wrong one.

**`TEXT OUTSIDE A SCROLLING CARD`** is the defect the document never admits to: a card
that scrolls horizontally hides part of its own content, and the page overflows by nothing
at all. Per card it gives how many pixels are hidden, how many pieces of text are **cut at
the edge** (straddling it, so a figure is severed mid-character, which is the bad one),
how many are entirely past it, and how many were measured in total. That last number is
there so an empty finding can be told from a card nobody looked inside.

**`CLIPPED TEXT`** is text whose own box is too narrow for it, `scrollWidth` against
`clientWidth`, with how many pixels do not fit. Reported per width, since a defect at
768 px is usually not one at 390 px.

**`TOUCH TARGETS UNDER 44 PX`** and **`TEXT UNDER 12 PX`** are measured at the narrowest
width of the run: height under 44 px is enough to bother a thumb, and a computed font size
under 12 px is not readable on a phone.

**`WHAT THE PAGES COMPLAINED ABOUT`** is four things collected together: exceptions the page
threw, anything it logged at `console.error`, requests that never landed, and responses of
400 or worse. A route can be measured _and_ appear here: a console error is a fact about the
page, not a reason to withhold its numbers. Aborted requests are dropped, because a
navigation cancels whatever was in flight and the next page asks again.

**`HEIGHT`** is the six longest pages, which is where a phone reader scrolls most.

Every list is grouped by component signature with the number of pages it appears on, so a
component repeated forty times reads as one defect rather than forty.

### Its two noise rules

Both were learned from false positives:

- an element narrower than 4 px is a screen-reader label, clipped by construction, and is
  not a defect;
- one component repeated forty times is one defect, not forty, so nothing is counted flat.

### Where it was wrong before

It lived outside the repository until it was ported here, and it carried five defects that
the file's own header documents in detail. In short: it measured at `networkidle`, which is
before a `useQuery` has answered, so it once measured a loading skeleton and reported "no
defect" on an account view it had never seen; it asked whether the _document_ overflowed, so
it stayed silent while amounts were painted outside a scrolling card; it signed in at every
width until the rate limiter refused it; its sign-in click was itself racy, counting the demo
button before React had drawn it, so some runs measured the login form under all forty route
names and called it clean; and it watched only `pageerror`, so a page whose module failed to
import was measured as a short page with text on it.

That last one is why signing in here is a chain of assertions ending in a call to
`/api/auth/me`, and why a route that lands on `/connexion` mid-run stops the whole sweep
with a message and a non-zero exit rather than measuring what it finds there. **A report
this tool prints is evidence that it signed in.** A run that could not stops without
printing one.

A sixth defect came from the same family and was found while sharing this code with the
contrast sweep: link discovery still walked `/comptes-v2`, months after that subtree had
moved to `/comptes` and the old address had become a redirect. It came back with zero
addresses, so no category, no tab and no account was in any run, and the report looked
exactly like one that had visited them all. It now walks `/comptes` and prints a loud
`NONE` when it finds nothing, since the count is the only place that silence shows.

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

| Variable                         | Default                  | What it is                                                                                 |
| -------------------------------- | ------------------------ | ------------------------------------------------------------------------------------------ |
| `BASE`                           | `http://localhost:5173`  | The instance to measure. Any address; there is none in the file.                           |
| `ROUTES`                         | the routes of `App.tsx`  | Comma-separated paths without the leading slash. Setting it also turns link discovery off. |
| `SKINS`                          | the twelve of `skins.ts` | Comma-separated skin ids, both appearances each.                                           |
| `STATES`                         | `rest`                   | `rest`, `hover`, `focus`, comma-separated. An unknown one is refused, not ignored.         |
| `WIDTH`, `HEIGHT`                | `1280`, `900`            | The viewport. Under 52rem the tables become cards.                                         |
| `OVERLAYS`                       | unset                    | `1` measures what a click opens instead of the page at rest. See below.                    |
| `SIGNED_OUT`                     | unset                    | `1` measures the screens that exist before a session. See below.                           |
| `OUT_DIR`                        | `tools/contrast-out`     | Where `contrast.json` goes. Git ignores the default.                                       |
| `CHROMIUM_PATH`                  | Playwright's own browser | A browser binary, when you need a specific one.                                            |
| `CONTENT_TIMEOUT`                | `20000`                  | How long a page gets to show real content before it is filed as unmeasured.                |
| `BADLEN_USER`, `BADLEN_PASSWORD` | `demo`, `demo`           | Only used on an instance with no demo button.                                              |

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

A state is a rendering like any other, and two of the defects of this night were only ever
drawn in one. Both are the same mechanism: a translucent wash has no ground of its own, and
every ink of this app now sits at its exact floor against `--surface-2`, so a wash that ends
up over that ground has already spent a margin that no longer exists.

- The demonstration chip is inside the account button, and that button paints itself
  `--surface-2` on hover and for as long as its menu is open. Its 15 % wash of `--c-cash`
  therefore changed ground under the pointer, and the word read 3.85:1 on three palettes.
  Mixing the wash towards `var(--surface)` instead of `transparent` makes the chip the same
  colour in every state, and the colour it already was at rest.
- The dotted phrase of a hover card asked for its focus state as `focus-visible:bg-brand/10`.
  Focused, its faint ink read 3.79:1 on ten palettes. It now draws the ring its sibling
  trigger draws, which is also a stronger focus indicator than a wash.

Neither is reachable at rest, so the five full runs before this one could not see them. The
cost is one run instead of three: 54 routes, 24 palettes and 3 states take about 25 minutes,
because a state re-measures only what can hold it.

One caution that costs a whole run: **write nothing under `apps/web/src` while a sweep is
running**. Vite's watcher reloads the page under the browser, and a reload in the middle of a
measure kills it with `Execution context was destroyed, most likely because of a navigation`.
Creating and deleting a scratch test file was enough to end a run at its thirteenth route.

### What a click opens: `OVERLAYS=1`

Everything above measures a page nobody has touched, and a dialog is not in the document
until a control is pressed. So the eight modal windows, the drawers and the home-made
dropdown were in no contrast run at all, on any palette, until this switch existed.

```sh
BASE=http://localhost:5173 pnpm contrast:overlays
```

It presses the controls of each route the way `dialogs.mjs` does, and measures the colours
_inside_ whatever opens on top, on the same twenty-four palettes and against the same
floors. The pressing itself is `tools/lib/badlen-overlays.mjs`, imported by both sweeps:
one walk, so that the two of them open the same things the same way, and so that this one
inherits the four measurement defects the overlay sweep has already paid for.

Three things about it are worth knowing before reading its report:

- **The panel is measured, not the page under it.** `collect` is scoped to the open
  overlay, so the six hundred rows of `/transactions` behind a dialog are not measured
  again under its name. Only what is _found_ is narrowed: the surface each target is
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
beside it, were in no contrast run at all on any palette. The sweep was not skipping them:
with a session it could not reach them.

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
  frame it lands on. The first run reported `#1b1b17` ink on a `#1a1a16` surface at 1.01:1
  on nine dark palettes: the light palette's ink, caught halfway to the dark one. It now
  injects `transition: none` rather than waiting, which is a guess at the longest fade on
  the page.
- **`opacity: 0` is not a contrast defect.** The rail's collapse handle is invisible until
  the rail is hovered; composited, it read as a white icon on white on all twenty-four
  palettes. Its hover state is real and is what `STATES=hover` is for; at rest there is
  nothing on screen to measure.
- **A background image is not a reason to give up.** A first version filed everything over
  one as unmeasurable, which on one page was 168 components, because of the paper texture
  above. Giving up there is giving up on everything.
- **A colour is painted, not parsed.** Tailwind v4 writes every colour-with-opacity as a
  `color-mix(in oklab, …)` and Chrome hands it back in that space:
  `oklab(0.945947 -0.000286 0.0124 / 0.4)`. Read as three numbers that is black, so a 40 %
  card tint over white became a `#999999` backdrop and twenty-six of the fifty-five
  findings of the first full run were that one mistake. Colours are now painted onto a 1x1
  canvas over white and over black, which gives the alpha from the distance between the two
  readings and the colour from the black one, and works in every space a browser accepts.
- **An `<svg>` paints nothing.** `fill` and `stroke` on the root only matter because the
  shapes inside inherit them, which is how a lucide icon works: the root carries
  `stroke="currentColor"` and its four paths draw with it. A chart is the other shape —
  every recharts mark sets its own `fill`, nothing inherits, and the root's computed `fill`
  stays at the CSS initial value, `rgb(0, 0, 0)`. Read regardless, that initial black
  became the ink of every chart and reported a sparkline at 1.08:1 on sixteen dark
  palettes: the loudest finding of the first full run, in a colour painted nowhere on the
  page. The root's colour is now only ink when a visible painting descendant actually draws
  with it, and the drawings that fail that test are printed under
  `NOT MEASURED, THEIR MARKS CARRY THEIR OWN COLOUR` rather than dropped. Their marks are
  the `--c-*` hues and this tool says nothing about them.
- **Inside an `<svg>`, `color` is not the ink.** The letters of an axis label are painted by
  `fill`, and recharts sets that per element; `color` is only what `currentColor` would
  resolve to. Read as `color`, every tick on every chart was measured in the ink of the
  page rather than in its own.
- **A `Range` measures the box the text wants, not the box it gets.** `sr-only` is one
  pixel of box with `overflow: hidden` over it, and the words inside overflow it silently;
  a `Range` around them comes back a hundred pixels wide, so a screen-reader label read as
  ordinary text in a colour no eye receives. The 4 px rule only caught the short ones.
  Three of the twelve findings left on the fourth full run were the same `span.sr-only`
  under a tinted cell. Text is now skipped when it or an ancestor is clipped to under 4 px,
  and the run counts them at the end: WCAG 1.4.3 is about perceiving text visually, and
  text that is not rendered visually has no ratio to clear.

It measures twenty-four palettes on one page load: `ThemeProvider` writes `data-theme` and
`data-skin` on `<html>` and every token is an attribute selector, so a palette change is
two attributes and a recomputed cascade. The attributes are read back after each measure:
if React had put its own values back, every palette after the first would be a copy of the
default reported under another name.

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
what they mean in the two sweeps above. Four more belong to the overlay run below:
`OVERLAYS` (unset; `1` presses instead of reading), `OPEN_WAIT` (350 ms), `MAX_CANDIDATES`
(80 controls pressed per route) and `TRIES_PER_SIGNATURE` (2 routes before a control that
has opened nothing is dropped). That run writes `a11y-overlays.json` rather than
`a11y.json`, and takes about a quarter of an hour for the 54 routes, a third of it on
`/transactions`.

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
`tools/lib/badlen-overlays.mjs`, the same walk `dialogs.mjs` and `contrast.mjs` use, so the
three sweeps open the same panels the same way and none of them has its own copy of a
sign-in or of a click loop.

The reason for it is the shape of the defect it looks for. A close cross, the entries of a
menu and the fields of a drawer are exactly the controls that reach a page with no name, and
none of them exists in the document until something is pressed. Fourteen distinct panels of
this app are in this run and in no line of the sweep at rest.

Inside a panel, the collection is bounded to it. Every element under the overlay is marked
`data-a11y-in`, and the marks are what tell the panel apart from the accessibility tree of
the whole document, which is what `getFullAXTree` answers whatever is open: without the
bound, the two hundred rows of `/transactions` would be measured again under the name of
each dialog drawn in front of them. A panel whose signature has already been measured on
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
land on for each tappable thing, on a phone and on a tablet. The floor is 44 px in both
directions, which is this app's own rule (`pointer-coarse:min-h-11`, spelt out in
`components/ui.tsx`) and WCAG 2.5.5.

It exists because `apps/web/src/test/touchFloor.test.ts` reads the sources. That test proves
the floor is _spelt_ right and cannot prove it is _reached_: jsdom resolves no media query,
so a `pointer-coarse:` class that never applies renders exactly like one that does, and a
control that was never given the class at all is invisible to it in both senses. The first
full run of this found 1 276 targets under the floor across 34 components, on pages whose
sources that test passes.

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
in the sweeps above. Two more are its own: `FLOOR` (44) and `VIEWPORTS`
(`390x844,820x1180` — a phone and a tablet, because half of this app's coarse-pointer rules
are written `max-lg:` and the two sides of that line are different markup). Four belong to
the overlay mode below: `OVERLAYS` (unset; `1` presses instead of reading), `OPEN_WAIT`
(350 ms), `MAX_CANDIDATES` (80) and `TRIES_PER_SIGNATURE` (2).

**The finger is emulated, and the run says so out loud.** `hasTouch: true` is what makes
`(pointer: coarse)` match in Chromium; without it every `pointer-coarse:` utility in the app
is inert. So the media query is asked of the browser on the first page and the run refuses
to measure if it does not match. The reverse mistake is the quiet one: a sweep that lost the
flag would report a clean app in a paragraph that reads exactly like a true one.

### What a target's size is here

Not the element's box: the region a tap reaches it from. Three things separate the two, and
all three are in this app.

- **An overlay or a pseudo-element** stretching past the box, which is how a 14 px mark is
  given 44 px of tap without moving a pixel of the line it sits in.
- **A `<label>`**, which activates its control from anywhere on itself: the control can be a
  1 px `sr-only` input and the target is the whole label.
- **Something on top of it**, which takes the tap instead.

So the size is hit-tested: from the centre outward, as far as `elementFromPoint` still
answers with the element, a descendant of it, or a label bound to it. `elementFromPoint` only
answers inside the viewport, so the page is walked down a screenful at a time and each
element is measured on the first screen that holds it whole. What never came into view whole
— a row inside a horizontal scroller, mostly — is measured on its box alone and counted
apart: that figure is a floor on the truth, never an overstatement.

What the sweep counts as a target is anything focusable or clickable, which is a proxy and
not the definition: WCAG calls a target a region that **accepts a pointer action**, and a
focusable thing that answers no pointer is not one. This app has ten of them, and they cost
four iterations of report: recharts makes every chart a `<svg role="application" tabindex=0>`,
so the ten trend sparklines of `/positions`, 96 × 28, came back under the floor every run.
Only a measurement settles that kind of line, and it is not a measurement this tool can take
what a tap does has to be tried. Tried here: nothing opens, nothing navigates, no text
changes, and the whole of the effect is a `recharts-active-dot` of 4 px carrying nothing,
since that chart has no `Tooltip`. The fix was therefore to stop accepting the pointer
(`pointer-events-none`, which leaves focus and the accessible name alone) rather than to grow
the chart, and the ten readings left the report by the `pointer-events:none` door.

The page is walked down **twice**, and the first pass asks for 44 px of room on every side of
the box rather than for the box alone. Outside the viewport `elementFromPoint` answers
`null`, which the walk cannot tell apart from "something else is there", so a mark measured
two pixels below the top of the screen reads 45 × 36 and comes back a defect where the same
mark reads 46 everywhere else. The second pass takes whatever the first left, on the old
terms: an element taller than a screen has no pass that could give it that margin, and its
reading is a floor on the truth either way.

### Reading the report

**`PAGES NEVER MEASURED`** first, as always: the only section that says what the run does
not know.

**`TARGETS UNDER 44px`** is the finding, grouped by component, with the smallest reading of
each and the distance to its nearest neighbour. That distance is not decoration: WCAG 2.5.8
lets an undersized target pass when nothing else is within a finger of it, and a lone control
in a corner and one in a row of five are not the same risk under any floor.

**`TARGETS SOMETHING ELSE TAKES THE TAP FOR`** is the other half of "everything that can be
clicked can be reached": a target of the right size whose own centre answers with another
element is as unusable as one too small, and no size measurement says so. It is also the
check that keeps the pseudo-element trick honest — a 44 px square of tap around a 14 px mark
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

**"Inline in a sentence" takes three conditions, and the third one was missing.** Inline
display is the obvious one and it is almost useless alone: a Tailwind button is
`inline-flex`, so every icon button in this app answers yes. "The block it sits in holds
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
with `dialogs.mjs`, `contrast.mjs` and `a11y.mjs`, so the four sweeps open the same panels
the same way; that file's header says what it does and does not press (never "Supprimer",
never "Déconnexion").

Inside a panel the collection is bounded to the panel, while the hit test stays a question
asked of the whole document: what takes a tap at a point is whatever is painted there.

**A panel is not walked down in screenfuls, because a panel is not the page.** A fixed
dialog does not move when the document scrolls, and a dialog that locks the body's scroll
answers no scroll at all: the screenful walk left 61 of the 82 targets of the panels of
`/positions` never fully in view, and a target measured on its box alone reads short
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
reads them, and the elements the DOM offers to a tab that no tab ever reached.

The other three sweeps measure a page at rest, which is why none of them can answer any of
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

Without Docker, `BASE=http://localhost:5173 pnpm keyboard`. `BASE`, `ROUTES`, `WIDTH`,
`HEIGHT`, `OUT_DIR`, `CHROMIUM_PATH`, `CONTENT_TIMEOUT`, `BADLEN_USER` and
`BADLEN_PASSWORD` mean what they mean in the sweeps above. One is its own: `MAX_STOPS`
(1 500), the ceiling on a single walk. A route that hits it is printed under
`WALKS CUT SHORT`, because a walk that stopped early and a walk that finished otherwise
print the same clean lines — and its unreached controls are then not a finding either, for
the reason `OVERLAYS=1` below paid for.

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

The first version compared computed styles instead, hashing the element, its ancestors, its
descendants and their pseudo-elements, and it reported nothing at all over thirty routes.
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
identical. The shape that produced all thirteen of the first run's findings was a field
asking for its ring with `focus:border-brand focus:outline-none`: the border half is dead
here (an unlayered rule in `index.css` beats every border-colour utility) and the outline
half worked, so the browser's own ring was removed and nothing replaced it.

**`STOPS DRAWN NOWHERE A VISITOR CAN SEE`** is a stop whose box is empty or entirely
outside the viewport _after_ the browser has scrolled to it. **`STOPS BEHIND SOMETHING
ELSE`** is WCAG 2.4.11: every point of its visible box answers with another element. An
ancestor answering is a scroller clipping it and not an overlay — the touch sweep paid for
that distinction and this one inherits it.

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

### What a click opens: `OVERLAYS=1`

`OVERLAYS=1 pnpm keyboard:overlays` presses the controls of each route instead of reading
the page, with the same shared walk as the three sweeps above (`lib/badlen-overlays.mjs`),
and asks the same six questions of the panel that appeared, its stops only. Whether focus
is _held_ inside an open dialog, whether `Escape` closes it and whether the trigger gets
its focus back stay `dialogs.mjs`'s questions; this mode asks the one that sweep never
asks: **once inside, can a visitor see where they are.**

Four variables of its own, all shared with the other overlay modes: `OPEN_WAIT` (350 ms),
`MAX_CANDIDATES` (80 controls pressed per route), `TRIES_PER_SIGNATURE` (2 routes before a
control that has opened nothing is dropped) and `MAX_PANEL_STOPS` (60, the ceiling on one
panel's walk). The report goes to `keyboard-overlays.json`, and the panel a stop was walked
in is part of its grouping key: the same close cross drawn in two dialogs is two components
to fix.

Two things are done differently inside a panel, and the panel forces both:

- **The second photograph moves focus, it does not blur.** The home-made dropdown closes
  when focus leaves it, which is the fix of iteration 11 and not a bug to work around: a
  `blur()` between the two shots photographs the page where the list used to be and calls
  every option's ring visible. So focus goes to another control of the same panel, at least
  24 px clear of the frame being photographed (a ring is drawn _outside_ its control, so a
  neighbour 8 px away lights up in the picture), or else to the panel itself, lent a
  `tabindex="-1"` for the length of one shot. Only when both fail is it a `blur()`, and the
  walk then checks whether the panel survived it and stops rather than trusting the picture
  (`PANELS THE MEASUREMENT ITSELF CLOSED`).
- **The panel itself is walked over, not photographed.** The eight dialogs take focus on
  open through `useDialogFocus`, on a container carrying `tabindex="-1"` so a screen reader
  reads its name. It is not a control anyone tabs to, and asking it for a focus ring would
  report the hook that fixed the keyboard as eight defects.

The walk ends the moment a `Tab` leaves the panel or comes back to a stop it has already
seen. Neither is a finding here: a modal that cycles is a modal doing its job, and a
dropdown that lets a `Tab` out and closes behind it is the shape it was given.

Proven on a hand-written page carrying four panels: a dialog that does everything right, a
dialog holding a button with no ring at all, one drawn at `left: -9999px`, one under a
cover and one its own trap never reaches, a three-option list whose last option has no
ring, and a one-option list. It names the five planted defects in the five right sections
and leaves the good dialog and the good options out of all of them. Two of those five were
invisible to the first version: pressing `Tab` before reading the stop focus was already on
left the **first** option of every dropdown unmeasured, and the one-option list unmeasured
entirely.

Proven a second time against the app itself, because a probe page proves the tool and not
the reading of a real panel: `style={{ outline: 'none' }}` on the Cancel button of
`goals/ConfirmDialog.tsx` comes back as one component, in the right dialog, on `/objectifs`;
removed, the same run is clean again.

**A ceiling is not a finding.** `MAX_PANEL_STOPS` was 60 on the first full run, the two
category lists of this app are 107 options long, and the options the walk had been stopped
before reaching were filed as options a `Tab` cannot reach: 93 elements, two components,
none of them real. A walk that was cut short no longer answers that question at all — in
either mode — and the panel is named under `PANELS CUT SHORT`.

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

A clean report from an unproven sweep is the failure mode this repository has paid for
seven times, so this one is pointed at a hand-written page carrying one planted defect of
each kind: a button with `:focus { outline: none }` and nothing else, a button that removes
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
  the walk has already scrolled past. Fifteen components of the first credible run were that
  single mistake, and every one of them was below the first screenful.
- **A radio group is one tab stop, not one per radio.** The tab order holds the checked
  radio, or the first when none is, and the arrow keys move within the group. Listing them
  all as focusable turns a correctly built group into a "never reached by a tab" finding,
  which is what the sealed-backup radio of `/reglages/donnees` was.

## `dialogs.mjs` — every dialog, drawer and menu opened, and keys pressed at it

The four sweeps above all measure a page nobody has touched, and `keyboard.mjs` names what
that leaves out in its own header: "a dialog that is not open and a menu that is closed,
and therefore the two questions those ask". This one presses controls until something
opens on top of the page, and then asks four questions of it, all four facts:

- **Does focus go in?** A modal that opens with focus still on the button behind the
  backdrop means the next `Tab` lands behind the overlay (WCAG 2.4.3).
- **Does focus stay in?** `aria-modal="true"` promises a screen reader that the rest of the
  document is not there. A `Tab` that reaches it anyway makes the two halves of the page
  disagree (2.4.3, 2.4.11).
- **Is there a way out with a key?** An overlay whose only close is a mouse click on the
  backdrop is a keyboard trap (2.1.2).
- **Does focus come back?** Closing an overlay destroys the element focus was on. Nothing
  catching it means `<body>`, and the next `Tab` restarts at the top of the document.

### Running it

```sh
docker run --rm --network host \
  -v "$PWD:$PWD" -w "$PWD" \
  -e BASE=http://localhost:5173 \
  -e OUT_DIR=/tmp/dialogs \
  -e CHROMIUM_PATH=/ms-playwright/chromium-1234/chrome-linux64/chrome \
  mcr.microsoft.com/playwright:v1.62.0-noble \
  node tools/dialogs.mjs
```

Without Docker, `BASE=http://localhost:5173 pnpm dialogs`. `BASE`, `ROUTES`, `WIDTH`,
`HEIGHT`, `OUT_DIR`, `CHROMIUM_PATH`, `CONTENT_TIMEOUT`, `BADLEN_USER` and
`BADLEN_PASSWORD` mean what they mean in the sweeps above. Three are its own: `OPEN_WAIT`
(350 ms, how long an overlay is given to appear), `MAX_TABS` (40, presses inside one
overlay) and `MAX_CANDIDATES` (80, controls pressed per route). Twenty-five minutes for the
54 routes.

### Why nothing is written down

There is no list of "click this on that page". On each route every enabled control that is
not a link is pressed, one at a time, and whatever appears on top is measured; a control
that opens nothing costs one click, and the page is reloaded only when something opened or
when the click navigated. A list would be a second inventory to keep, and this directory
has already paid for one that went quietly wrong: `/comptes-v2` became a redirect and
twenty pages sat in no sweep at all, with every report reading exactly like a complete one.

Two controls are left alone. Links, because a link is a page and not an overlay. And
anything named like signing out, because every route after it would be the login form
measured under another name.

A control of the same shape and the same first two words is pressed on two routes at most
(`TRIES_PER_SIGNATURE`): the header and the sidebar are on all 54 pages. A disclosure that
opened nothing is pressed a second time to put it back, or the sidebar a visitor never
collapsed stays collapsed for the rest of the run.

This walk lives in `tools/lib/badlen-overlays.mjs` and not in this file, because the
contrast sweep needs the same one to reach the same panels (`OVERLAYS=1`). Two copies of
it would drift, and this directory knows what that costs: the sign-in was duplicated once
and the copy went on reporting the login form under forty route names.

### Reading the report

**`PAGES NEVER OPENED`** and **`ROUTES WHOSE CONTROLS WERE NOT ALL PRESSED`** first: the two
sections that say what the run does not know. Then the four defect sections above, then
**`OVERLAYS THAT DO NOT SAY WHAT THEY ARE`** (it covers the page and holds controls, and
carries no `dialog`, `menu` or `listbox` role, so it was found by its shape), and last
**`EVERY OVERLAY THIS RUN OPENED`**, which is how a reader sees what it never reached.

### What it cannot see

Anything behind a link, a drag, a hover, or two clicks in a row: the correction of one
dated order opens from a row of the lot table, which is itself inside the panel one press
already opened, and no single press reaches it. Anything the demo account is not shown, which includes the erase-my-figures dialog of
`/reglages/donnees`. And any overlay that needs a value typed before it will open.

### The four things it had to learn

- **`el.click()` moves focus nowhere.** Pressing a trigger without focusing it first leaves
  the sequential navigation start point at the top of the document, so the first `Tab`
  after opening lands on the first control of the page rather than on the one after the
  trigger. Both are outside the dialog, so the finding is the same and the sentence
  explaining it is false. The trigger is focused and then clicked, which is also exactly
  what a visitor without a mouse does.
- **New means newly drawn, not newly in the document.** React mounts this app's dialogs
  when they open, so comparing node lists works here — and the probe page, which hides its
  dialogs with an attribute instead, made the sweep report four planted defects as a clean
  page. The snapshot taken before each click is of what is _visible_; `checkVisibility()`
  over five thousand nodes costs five milliseconds.
- **Closed means no longer drawn.** Asking `isConnected` of an overlay closed by a class
  says every one of them stayed open, and the probe's good dialog came back as a keyboard
  trap for it.
- **A walk that tabbed its way out did not drop focus.** A non-modal list that closes when
  focus leaves it hands focus to wherever `Tab` was going, and on the last stop of a
  document that is `<body>` — the browser cycling out of the page, not the app losing
  anything. Only a close by a key, with focus inside, is asked "where did focus go". The
  "1 an" list of `/reglages/apparence`, whose trigger is the thirty-fifth and last stop of
  that page, is the one finding that survived the fix until this was understood.

### The page that proves it

Pointed at a hand-written page carrying one dialog of each kind: one that does everything
right (focus in, focus held, `Escape` out, focus back), one that does none of it, one with
no way out but the mouse, and one that covers the page carrying no role. It names the last
three in exactly the right sections, and leaves the good one out of all of them.

## `ghost-fixtures.mjs` — the sample answers the loading skeletons are drawn from

A skeleton in this app is the real page mounted a second time with its queries already
answered and its ink taken away (`apps/web/src/components/ghost/GhostPage.tsx`), so what
has to be written down is not a layout but a set of API answers, one file per page under
`apps/web/src/components/ghost/fixtures/`. This writes them off a live instance.

Needs no browser. It signs in as the demonstration account, which is read-only, and takes
every long array down to 24 entries at any depth: `/dashboard` is 37,7 kB of which 29 kB is
one 129-point curve, and a curve needs a shape and not a year of days. The budget is 5 to
8 kB gzip per page and both sizes are printed, so a regeneration that blows it is visible.

Two things it must be run against: an instance whose `DEMO_SEED_ENABLED` is on, and one
whose account holds plausible data. Emptied structures do not produce a skeleton, they
produce the twenty-one `EmptyState` screens of the product.

```sh
API=http://localhost:3121 pnpm ghost-fixtures
```

## `capture-password-screens.mjs` — the three password screens, photographed

Signs in and walks to each of the three screens where a password is chosen — sign-up, the
reset form, and the change card under Settings then Security — in both themes and at 1280
and 390 px. Every shot is preceded by an assertion that the field it came for is on the
page, so a run that found nothing fails instead of writing a blank PNG.

It exists because the password policy is half a sentence to the reader, and a sentence is
read rather than described.

```sh
docker run --rm --network host -v "$PWD:$PWD" -w "$PWD" \
  -e WEB_URL=http://localhost:5273 -e E2E_USER=… -e E2E_PASSWORD=… \
  -e CHROMIUM_PATH=/ms-playwright/chromium-1234/chrome-linux64/chrome \
  mcr.microsoft.com/playwright:v1.62.0-noble \
  node tools/capture-password-screens.mjs screens
```

Without `E2E_USER` and `E2E_PASSWORD` it photographs the two screens that need no session
and says it skipped the third. `pnpm password-screens` is the same run outside Docker.

## `check-legacy-passwords.mjs` — nobody is locked out by the minimum

Signs in, in a real browser, as the four-character demonstration account (typed, and
through the one-click button) and as an account holding a password shorter than the
current minimum, and fails if the sign-in field ever carries a `minlength` attribute.

`password-policy.live.test.ts` proves the same thing over HTTP. This walks it in a browser
because the minimum also exists as an attribute on a field, and an attribute copied onto
the sign-in box would refuse the owner before a request is ever made — which no
server-side test can see.

```sh
docker run --rm --network host -v "$PWD:$PWD" -w "$PWD" \
  -e WEB_URL=http://localhost:5273 -e LEGACY_USER=… -e LEGACY_PASSWORD=… \
  -e CHROMIUM_PATH=/ms-playwright/chromium-1234/chrome-linux64/chrome \
  mcr.microsoft.com/playwright:v1.62.0-noble \
  node tools/check-legacy-passwords.mjs screens
```

## `capture-password-refusal.mjs` — what a refused password looks like

Types a weak password into the sign-up form and photographs the refusal, in both themes
and at 1280 and 390 px, with a different weak password per shot so the four images are
four different sentences. It fails rather than shooting if no banner with real text
appears, which is the failure mode a status-code check cannot see.

The strength check names the piece of the password that gives it away
(`apps/api/src/auth/password-strength.ts`), and that sentence is the deliverable: a
screenshot is what tells "the refusal reached the form, in the reader's language, under
the field" from "the API returned 400".

```sh
docker run --rm --network host -v "$PWD:$PWD" -w "$PWD" \
  -e WEB_URL=http://localhost:5273 \
  -e CHROMIUM_PATH=/ms-playwright/chromium-1234/chrome-linux64/chrome \
  mcr.microsoft.com/playwright:v1.62.0-noble \
  node tools/capture-password-refusal.mjs screens
```
