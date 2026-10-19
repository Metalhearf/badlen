# Tools kept for the record

The four tools below each answered one question during the August 2026 work that wrote
them. Nothing here is dead: the scripts are in `tools/`, every one still has its
`package.json` entry, and the day a question of the same shape comes back the recipe is
already written. This file is where that recipe lives, so that
[README.md](./README.md) can stay the four sweeps and the four tools that are actually in
daily use.

Each section is the documentation as it was written by the work that used the tool: the
command, what it measures, the thresholds it found and the traps it had to learn. The
measurements are dated where they matter, and a figure quoted here is a figure that was
observed on this machine rather than a target.

The one-line index of these four, with the last date each was used, is in
[README.md](./README.md#the-four-kept-for-the-record).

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

One row is expected to come back different, and it is declared in `REWRITTEN` at the top
of the file rather than corrected at the other end. Since 2026-09-20 `POST /api/data/import`
recomputes the net-worth point of the day once the rows have landed: the file's own point
of today was taken on the exporting machine, and the one worth keeping is this instance's
reading of what it now holds. Nothing is lost, one row is replaced by a better one, and
every other day of the history is restored untouched. That point is set aside on both
sides before the census is compared, and the count is printed under "reecrit par la
restauration, et attendu", because a bench that dropped rows in silence would be the
census that reads as a clean bill.

`--twice` answers the question a reader asks the day they click twice. A restore merges
rather than replaces, so the second landing has to leave them exactly where the first one
did; the second census is judged against the first, and a row that appears fails the run.

It needs `apps/api/dist` built, because it borrows the generated Prisma client, reached
from the root through a `createRequire` on `apps/api/package.json`.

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

What it caught on 2026-09-26, five weeks after it was last run: `POST /api/data/import`
answered 500 on this base while every row of the backup was in the database. A holding is
a Decimal(38,18) quantity times a Decimal(38,8) price, and the widest of each multiply to
fifty digits, so the net worth the import recomputes afterwards did not fit the
Decimal(38,2) column it is written to. The restore had succeeded and the reader was told
the server had broken. The roundtrip suite beside it stayed green throughout: it builds
the service in process, and the recomputation is on the HTTP path only.

It writes with the Prisma client and not through the create routes, and that is the point:
`@IsIn(ACCOUNT_TYPES)` and the DTOs are exactly what keeps some of these values out of an
ordinary database, while the export and the restore both read the database rather than a
DTO. A migration from another product puts rows in the same way.

`--replace` deletes that one reader, by id, before planting again. Nothing else is ever
removed, and it refuses `5432`, `5173` and `3001` in the connection string rather than
warning about them: this writes, and the running instance holds real operations.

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

The default route list is `apps/web/e2e/routes.ts`, the inventory the end-to-end suite
walks, which parses the route table out of `apps/web/src/App.tsx`. To it the sweep adds the
addresses of the wealth section it discovers by following links, since those carry account
ids that belong to the seeded database. The discovered ones are printed before it starts.

A route that a router calls one page and a reader calls eight is counted the reader's way,
and the inventory is where that happens: `/outils/:slug` becomes the eight slugs of
`components/tools/registry.tsx`, and `/apprendre/cours/:slug` the chapters of the course
locale, each read from the file the app itself renders.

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

**`TOUCH TARGETS UNDER 36 PX`** and **`TEXT UNDER 12 PX`** are measured at the narrowest
width of the run: height under 36 px is enough to bother a thumb, and a computed font size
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
opens on top of the page, and then asks five questions of it, all five facts:

- **Does focus go in?** A modal that opens with focus still on the button behind the
  backdrop means the next `Tab` lands behind the overlay (WCAG 2.4.3).
- **Does focus stay in?** `aria-modal="true"` promises a screen reader that the rest of the
  document is not there. A `Tab` that reaches it anyway makes the two halves of the page
  disagree (2.4.3, 2.4.11).
- **Is there a way out with a key?** An overlay whose only close is a mouse click on the
  backdrop is a keyboard trap (2.1.2).
- **Does focus come back?** Closing an overlay destroys the element focus was on. Nothing
  catching it means `<body>`, and the next `Tab` restarts at the top of the document.
- **Can a mouse reach everything in it?** The four above are a keyboard visitor's, and an
  overlay passes all four while a mouse cannot finish the form in it: a panel taller than
  the window, on a backdrop that does not scroll, has its last controls outside the window
  and no gesture that brings them in. Each control that starts out of view is asked to
  scroll itself in and measured again, so the finding is "nothing can bring this in" and
  never "this is below the fold".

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
[README.md](./README.md). Four are its own: `OPEN_WAIT`
(350 ms, how long an overlay is given to appear), `MAX_TABS` (40, presses inside one
overlay), `MAX_CANDIDATES` (80, controls pressed per route) and `REACH_HEIGHT` (660, the
short window the fifth question is asked in as well). Twenty-five minutes for the
54 routes.

`HEIGHT` is 900 and most laptops never are: a 1366x768 screen leaves about 660px of window
once the browser's own chrome is off it. So every open overlay is measured twice, at
`HEIGHT` and at `REACH_HEIGHT`, the height alone changing between the two — this app's
layout branches on width, and a narrower window would be a different set of components
measured under the same names.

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
sections that say what the run does not know. Then the five defect sections above —
**`OVERLAYS WITH A CONTROL NOTHING CAN BRING INTO THE WINDOW`** being the fifth, followed
by the tall-but-reachable panels it is deliberately not about — then
**`OVERLAYS THAT DO NOT SAY WHAT THEY ARE`** (it covers the page and holds controls, and
carries no `dialog`, `menu` or `listbox` role, so it was found by its shape), and last
**`EVERY OVERLAY THIS RUN OPENED`**, which is how a reader sees what it never reached.

### What it cannot see

Anything behind a link, a drag, a hover, or two clicks in a row: the correction of one
dated order opens from a row of the lot table, which is itself inside the panel one press
already opened, and no single press reaches it. Anything the demo account is not shown, which includes the erase-my-figures dialog of
`/reglages/donnees`. And any overlay that needs a value typed before it will open.

### The five things it had to learn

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
- **A window the sweep chose is not a window a reader has.** Four clean runs said nothing
  about the entry dialog, 784px tall with its Save button at 775px: in the 900px window of
  the run it fitted, and the four questions it was asked were all a keyboard's, which that
  dialog answered perfectly while a mouse could not finish it. A sweep that measures one
  window answers for that window and for no other, which is why the fifth question carries
  its own short height.

### The page that proves it

Pointed at a hand-written page carrying one dialog of each kind: one that does everything
right (focus in, focus held, `Escape` out, focus back), one that does none of it, one with
no way out but the mouse, and one that covers the page carrying no role. It names the last
three in exactly the right sections, and leaves the good one out of all of them.
