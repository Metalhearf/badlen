# Tools

Things you run against a live instance when you want to know something. None of them is
part of `pnpm test`: each needs a server that is up and takes minutes, which is the
opposite of what a test suite is for.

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
`/comptes-v2` it discovers by following links, since those carry account ids that belong
to the seeded database. The discovered ones are printed before the sweep starts.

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
