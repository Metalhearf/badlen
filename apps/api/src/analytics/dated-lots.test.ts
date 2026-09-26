import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * What every figure computed from the dated buy/sell lots answers when there are none.
 *
 * The `Trade` table holds a dated lot per purchase and per sale, and the reader types
 * them: `LotsService` adds, corrects and deletes one from the positions screen. An empty
 * table is a starting point rather than a dead end, the state of a reader who has not
 * typed a lot yet, and every figure below has to say what it does in that state, because
 * that state is where every reader begins and where anyone who never wants to type a lot
 * stays. Left to itself, each of them answers a figure rather than an absence:
 *
 *   - the performance page reads zero money in, so the whole value of the portfolio
 *     becomes an unrealized gain, euro for euro, the annual table books every euro
 *     deposited as a market gain, and the volatility tile reads 0.0 %;
 *   - worse when the lots cover only part of the lines, because the machinery then
 *     runs on flows that are real but incomplete: on one covered line out of two, an
 *     IRR of 16 742 %, a TWR of 163 % and a Sharpe of 8.17;
 *   - the positions page announces a realized gain of exactly 0 EUR, which is a
 *     statement about sells that were never recorded.
 *
 * The last part of this file is the guard for the reader added tomorrow: every read
 * of `prisma.trade` in the sources has to state what it does with an empty table, so
 * a new figure cannot be derived from the lots and stay silent about their absence.
 * The writers are enumerated the same way and for the mirror reason: each of them is a
 * way lots come into existence, and which they are decides whether an empty table is a
 * fact about the reader or a gap in the product.
 */

/** What a reader of the lots does when the table holds nothing for that user. */
type Handling =
  /** Answers null, and the surface says the figure is unknown rather than zero. */
  | 'null-and-say'
  /** Shows nothing at all: no card, no row, no figure derived from the absence. */
  | 'shows-nothing'
  /** Falls back to a stated approximation that does not pretend to be a lot. */
  | 'documented-fallback'
  /** Copies the lots as rows, so an empty table is an empty list and nothing else. */
  | 'rows-only'
  /**
   * Writes the rows the reader types, and derives nothing: an empty table is a line whose
   * quantity is still the stated one, which the screen says in as many words.
   */
  | 'writes-them'
  /**
   * Counts the rows and takes them away, deriving no figure at all. An empty table is a
   * count of zero in the report and nothing else, which is the one honest reading of an
   * absence here.
   */
  | 'counted-only'
  /**
   * Reads them to know how many units a line is held in. With none, the quantity the
   * reader stated for the line stands, unchanged and untouched by anything here: that is
   * the whole of the rule, and the screen names which of the two figures it shows.
   */
  | 'stated-quantity'
  /**
   * Reads them as the money the reader paid in over a window, so it can be taken back
   * out of the variation on screen. With none there is no known contribution: the
   * figure is the whole change of value, exactly what it was before any of this, and
   * the sentence naming an exclusion is not written, so nothing claims a subtraction
   * that did not happen.
   */
  | 'nothing-to-exclude';

interface LotReader {
  file: string;
  handling: Handling;
  why: string;
}

const LOT_READERS: LotReader[] = [
  {
    file: 'analytics/analytics.service.ts',
    handling: 'null-and-say',
    why: 'contributions, unrealized gain, IRR, TWR, volatility, Sharpe and the annual split are all null unless every invested line carries lots; lotCoverage carries the reason to the page',
  },
  {
    file: 'positions/positions.service.ts',
    handling: 'null-and-say',
    why: 'the realized gain and the total are null with no lot on file, and the lot list of a line is simply empty, which the detail panel already states; a line with no lot keeps the quantity that was stated for it, and its curves are drawn at that quantity over the whole stored history, which the page names as the assumption it is',
  },
  {
    file: 'accounts/valuation.service.ts',
    handling: 'stated-quantity',
    why: 'the account list, the dashboard and every stored snapshot are valued through this service, so it reads the same rule as the positions page: the lots when a line has them, the stated quantity when it has none, and never two answers on two screens',
  },
  {
    file: 'accounts/accounts.service.ts',
    handling: 'stated-quantity',
    why: 'the repair route asks whether the line carries a lot before it lets a hand-typed quantity through: with none it writes it as it always did, with one it answers 400 and names the lot table as the place to correct it',
  },
  {
    file: 'accounts/dashboard.service.ts',
    handling: 'nothing-to-exclude',
    why: "the variation pill of a filtered category subtracts the lots dated inside the window, so it reads the market's work rather than the reader's own transfers; with no lot the contribution is zero, the pill is the whole change of value as it always was, and the sentence naming an exclusion is absent",
  },
  {
    file: 'accounts/account-performance.service.ts',
    handling: 'shows-nothing',
    why: 'the Performance tab of one account states a return only for the account types whose money in and out is dated (recordsDatedFlows in the shared domain), which are exactly the ones a lot can exist on; on those, a line carrying no lot keeps its stated quantity as everywhere else, and on a passbook or a current account the tab draws the value curve, names its euro variation as a variation and says in one sentence that no performance is stated and why',
  },
  {
    file: 'accounts/snapshots.service.ts',
    handling: 'documented-fallback',
    why: 'reconstruction holds the quantity constant for an asset without lots instead of ramping it up, which is written at the point of use and never presented as a measured past',
  },
  {
    file: 'fees/fees.service.ts',
    handling: 'shows-nothing',
    why: "the card showing what each year cost is dated off the orders, because a line's fees arrive as one cumulative figure and a bar needs a day; with no lot on file that card is the operations' fees alone, no bar is derived from the absence, and the euros a line does carry stay in the totals through the line that carries them",
  },
  {
    file: 'recommendations/recommendations.service.ts',
    handling: 'shows-nothing',
    why: 'the investment-regularity advice needs dated buys to count the months; with none it emits no card at all rather than advising on an irregularity it cannot see',
  },
  {
    file: 'data-io/data-io.service.ts',
    handling: 'rows-only',
    why: 'export and restore carry the lots as rows, so an empty table exports empty and restores empty',
  },
  {
    file: 'demo/demo-seed.service.ts',
    handling: 'rows-only',
    why: 'writes the sample lots the demo holdings were computed from, which is why the demonstration account is the one that shows every lot-derived figure filled in',
  },
  {
    file: 'movements/movements.service.ts',
    handling: 'shows-nothing',
    why: 'the month-by-month movements of a perimeter list the lots beside the cash flows, so an empty table draws no order row, no sum invested on any month and no percentage anywhere: a current account is a list of cash flows and says nothing about orders it does not have. The one figure derived per row, the percentage since a purchase, is null on a security carrying no euro price and absent on every row that is not a purchase',
  },
  {
    file: 'positions/lots.service.ts',
    handling: 'writes-them',
    why: "the three routes that add, correct and delete a lot from the positions screen; it reads the line's own lots only to refuse a sell larger than what the line ever bought, and derives no figure from them",
  },
  {
    file: 'data-io/wipe.service.ts',
    handling: 'counted-only',
    why: 'the financial erasure counts the lots so it can say how many it took, and lets them go with their account; no figure is built on them, so an empty table simply reports zero',
  },
];

/** Source files (tests excluded) that touch the dated-lot table. */
function filesReadingTrades(): string[] {
  const root = join(__dirname, '..');
  const found: string[] = [];
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name !== 'generated' && entry.name !== 'node_modules') walk(full);
      } else if (entry.name.endsWith('.ts') && !entry.name.includes('.test.')) {
        // `readLots` beside the Prisma verbs: the reads of the lot table all go through
        // it now, so a file can read the lots without naming the delegate. Its own file
        // is the door rather than a reader: it hands the rows back and derives no figure,
        // so it has no answer to give about an empty table.
        if (full.endsWith(join('common', 'lot-quantity.ts'))) continue;
        if (
          /\btrade\s*\.\s*(findMany|findFirst|groupBy|count|aggregate|create)|\breadLots\(/.test(
            readFileSync(full, 'utf8'),
          )
        ) {
          found.push(full.slice(root.length + 1));
        }
      }
    }
  };
  walk(root);
  return found.sort();
}

describe('every figure built on the dated lots states what it does without them', () => {
  it('finds the readers it claims to watch', () => {
    // A scanner that matches nothing passes every assertion below in silence.
    expect(filesReadingTrades().length).toBeGreaterThanOrEqual(5);
  });

  it('has one decision per file that reads the lots', () => {
    expect(filesReadingTrades()).toEqual(LOT_READERS.map((r) => r.file).sort());
  });

  it('gives a reason with every decision', () => {
    for (const r of LOT_READERS) expect(r.why.length, r.file).toBeGreaterThan(20);
  });

  it('names every way a lot comes into existence', () => {
    // Three, and they are not interchangeable. The reader typing one on the positions
    // screen is the writer this file was built without: while it did not exist, an empty
    // table was the permanent state of every hand-typed account and the null answers
    // above were the only honest ones available. They still are for a reader who has
    // typed nothing, which is why nothing above changed when the writer arrived; what
    // changed is that the reader can now leave that state, and a figure that stayed null
    // once they had is a bug rather than honesty.
    const writers = LOT_READERS.filter(
      (r) => r.handling === 'rows-only' || r.handling === 'writes-them',
    ).map((r) => `${r.file} (${r.handling})`);
    expect(writers.sort()).toEqual([
      'data-io/data-io.service.ts (rows-only)',
      'demo/demo-seed.service.ts (rows-only)',
      'positions/lots.service.ts (writes-them)',
    ]);
  });
});
