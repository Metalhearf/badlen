# Tools kept for the record

The ten tools below each answered one question once, during the August 2026 work that
wrote them, and none has been run since. Nothing here is dead: the scripts are in
`tools/`, every one still has its `package.json` entry, and the day a question of the same
shape comes back the recipe is already written. This file is where that recipe lives, so
that [README.md](./README.md) can stay the four sweeps and the two gate tools that are
actually in daily use.

Each section is the documentation as it was written by the work that used the tool: the
command, what it measures, the thresholds it found and the traps it had to learn. The
measurements are dated where they matter, and a figure quoted here is a figure that was
observed on this machine rather than a target.

The one-line index of these ten, with the last date each was used, is in
[README.md](./README.md#the-ten-kept-for-the-record).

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
instant of every date rather than the day, which is what catches a date coming back at
midnight.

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
median of them cannot mean anything finer.

`cpuMs/frame` is the column that carries one. It is the delta of the CDP `ThreadTime`
counter across the drive, divided by the frames: the renderer main thread's own CPU time
for one frame of scrolling, in microsecond resolution and not quantised by anything. It
compares straight to the 16,7 ms a 60 Hz display allows a frame. `ticksPerFrame` is the
same drive read the other way, as vsync intervals consumed per frame delivered: 1,0 is
"kept up", 2,0 is "one frame in two". The two are independent and they agree.

**The floor of `cpuMs/frame`**, measured the same way, on scrollers of the same geometry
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
is ever created. The pass therefore watches the count _and_ the tag, and prints
`# ... did not settle` rather than a number it cannot stand behind. The search settles on
the word showing up in the first three rows, three and not one because an unfiltered list's
own first row is a Carrefour row once in forty.

The last lines report the whole taxonomy's option count, which reads 2 per row until the
reader reaches for a box.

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

Thirteen SQL copies of the demonstration account's 414 rows, each shifted thirty days back,
produce the right row count and the wrong page: the whole list draws forty-three distinct
labels, a search matches in multiples of thirteen, and every filter selects a thirteenth of
the table. A list is measured for what it draws,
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
`components/tools/registry.tsx` and stay French). A route that a router calls one page and
a reader calls eight has to be counted the reader's way.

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

- an element narrower than 4 px is a screen-reader label, clipped by construction, and is
  not a defect;
- one component repeated forty times is one defect, not forty, so nothing is counted flat.

### What one of its reports is evidence of

Signing in is a chain of assertions ending in a call to `/api/auth/me`, and a route that
lands on `/connexion` mid-run stops the whole sweep with a message and a non-zero exit
rather than measuring what it finds there. **A report this tool prints is evidence that it
signed in.** A run that could not stops without printing one.

Link discovery walks `/comptes` and prints a loud `NONE` when it finds nothing. A discovery
that comes back with zero addresses puts no category, no tab and no account in the run, and
the report then reads exactly like one that visited them all: the count is the only place
that silence shows.

## `dialogs.mjs` — every dialog, drawer and menu opened, and keys pressed at it

The four sweeps of [README.md](./README.md) measure a page nobody has touched, and
`keyboard.mjs` names what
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
`BADLEN_PASSWORD` mean what they mean in the four sweeps of
[README.md](./README.md). Three are its own: `OPEN_WAIT`
(350 ms, how long an overlay is given to appear), `MAX_TABS` (40, presses inside one
overlay) and `MAX_CANDIDATES` (80, controls pressed per route). Twenty-five minutes for the
54 routes.

### Why nothing is written down

There is no list of "click this on that page". On each route every enabled control that is
not a link is pressed, one at a time, and whatever appears on top is measured; a control
that opens nothing costs one click, and the page is reloaded only when something opened or
when the click navigated. A list would be a second inventory to keep, and an inventory that
goes quietly wrong leaves every report reading exactly like a complete one.

Two controls are left alone. Links, because a link is a page and not an overlay. And
anything named like signing out, because every route after it would be the login form
measured under another name.

A control of the same shape and the same first two words is pressed on two routes at most
(`TRIES_PER_SIGNATURE`): the header and the sidebar are on all 54 pages. A disclosure that
opened nothing is pressed a second time to put it back, or the sidebar a visitor never
collapsed stays collapsed for the rest of the run.

This walk lives in `tools/lib/badlen-overlays.mjs` and not in this file, because the
contrast sweep needs the same one to reach the same panels (`OVERLAYS=1`). Two copies of
it would drift, and a copied sign-in that stops working reports the login form under every
route name.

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
  when they open, so comparing node lists works here, but the probe page hides its dialogs
  with an attribute instead and a node-list comparison reports its four planted defects as
  a clean page. The snapshot taken before each click is of what is _visible_;
  `checkVisibility()` over five thousand nodes costs five milliseconds.
- **Closed means no longer drawn.** Asking `isConnected` of an overlay closed by a class
  says every one of them stayed open, and the probe's good dialog comes back as a keyboard
  trap for it.
- **A walk that tabbed its way out did not drop focus.** A non-modal list that closes when
  focus leaves it hands focus to wherever `Tab` was going, and on the last stop of a
  document that is `<body>` — the browser cycling out of the page, not the app losing
  anything. Only a close by a key, with focus inside, is asked "where did focus go". The
  "1 an" list of `/reglages/apparence`, whose trigger is the thirty-fifth and last stop of
  that page, is the shape of it.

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
