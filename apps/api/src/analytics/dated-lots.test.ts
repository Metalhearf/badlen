import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * What every figure computed from the dated buy/sell lots answers when there are none.
 *
 * The `Trade` table holds a dated lot per purchase and per sale. Nothing in the
 * product writes one: a lot arrives with a restored backup or with the demo seed, and
 * the import that would produce them is not built. A reader who typed their holdings
 * by hand therefore has an empty table for good, and every read of it used to answer
 * a figure rather than an absence:
 *
 *   - the performance page read zero money in, so the whole value of the portfolio
 *     became an unrealized gain (measured: 47 000 EUR of value announced as
 *     47 000 EUR of gain), the annual table booked every euro deposited as a market
 *     gain, and the volatility tile read 0.0 %;
 *   - worse when the lots covered only part of the lines, because the machinery then
 *     ran on flows that were real but incomplete: measured on one covered line out of
 *     two, an IRR of 16 742 %, a TWR of 163 % and a Sharpe of 8.17;
 *   - the positions page announced a realized gain of exactly 0 EUR, which is a
 *     statement about sells that were never recorded.
 *
 * The last part of this file is the guard for the reader added tomorrow: every read
 * of `prisma.trade` in the sources has to state what it does with an empty table, so
 * a new figure cannot be derived from the lots and stay silent about their absence.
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
   * Counts the rows and takes them away, deriving no figure at all. An empty table is a
   * count of zero in the report and nothing else, which is the one honest reading of an
   * absence here.
   */
  | 'counted-only';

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
    why: 'the realized gain and the total are null with no lot on file, and the lot list of a line is simply empty, which the detail panel already states',
  },
  {
    file: 'accounts/snapshots.service.ts',
    handling: 'documented-fallback',
    why: 'reconstruction holds the quantity constant for an asset without lots instead of ramping it up, which is written at the point of use and never presented as a measured past',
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
    why: 'writes the sample lots the demo holdings were computed from; it is the only writer in the product',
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
        if (
          /\btrade\s*\.\s*(findMany|findFirst|groupBy|count|aggregate|create)/.test(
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

  it('keeps the product without a writer of its own', () => {
    // The day something in the product records a lot, the whole premise of this file
    // changes: an empty table stops being the normal state of a hand-typed account
    // and the null answers above become a bug rather than honesty. Only the demo
    // seed and a restored backup write one today.
    const writers = LOT_READERS.filter((r) => r.handling === 'rows-only').map((r) => r.file);
    expect(writers).toEqual(['data-io/data-io.service.ts', 'demo/demo-seed.service.ts']);
  });
});
