import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { VALUATION_CURRENCY, isValuationCurrency } from './valuation-currency';

/**
 * Which reads of `PriceHistory` keep a non-euro row out of their answer, and which one
 * deliberately does not.
 *
 * The docblock of `valuation-currency.ts` used to say that a price arriving in dollars,
 * pence or francs was "read by nobody: every reader of `PriceHistory` filters on this
 * constant". The first half of that is what the totals do and the second half was a
 * claim about the whole table, and the export falsifies it: `DataIoService.exportPrices`
 * reads every row of the assets a reader reaches, whatever currency it is filed in, and
 * carries the currency into the file. That is the right behaviour for a backup, so the
 * sentence was the side that was wrong.
 *
 * This file pins both halves against the sources rather than against a memory of them:
 * every read call is listed with whether its argument names the constant, and every
 * entry that does not carries the reason. A read losing its filter flips its flag, a new
 * read that nobody thought about is absent from the list, and both are red.
 *
 * The scan reads with `readFileSync`, not a grep: `data-io.service.ts` carries a NUL
 * byte, so command-line greps skip it as binary and would report the one unfiltered read
 * as nonexistent.
 */

const API_SRC = join(__dirname, '..');

/** Prisma verbs that answer with rows, as opposed to the ones that write them. */
const READ_VERBS = new Set([
  'findMany',
  'findFirst',
  'findUnique',
  'findFirstOrThrow',
  'findUniqueOrThrow',
  'groupBy',
  'count',
  'aggregate',
]);

interface Read {
  /** Path under apps/api/src. */
  file: string;
  verb: string;
  /** Whether the call's own argument names VALUATION_CURRENCY. */
  filters: boolean;
}

/**
 * Every read of `prisma.priceHistory` in the product sources, in walk order.
 *
 * A read is "filtered" when the constant appears inside the call's own argument, which
 * is why `latestPriceMap`'s second statement counts as unfiltered here even though the
 * triples it narrows on were built from a groupBy that named it. Recording the raw fact
 * and giving the reason next to it is what keeps the list checkable.
 */
function priceHistoryReads(): Read[] {
  const found: Read[] = [];
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir).sort()) {
      if (entry === 'generated') continue;
      const full = join(dir, entry);
      if (statSync(full).isDirectory()) {
        walk(full);
        continue;
      }
      if (!entry.endsWith('.ts') || entry.includes('.test.')) continue;
      const source = readFileSync(full, 'utf8');
      for (const match of source.matchAll(/priceHistory\.(\w+)\(/g)) {
        const verb = match[1]!;
        if (!READ_VERBS.has(verb)) continue;
        found.push({
          file: full.slice(API_SRC.length + 1),
          verb,
          filters: callArgument(source, match.index + match[0].length).includes(
            'VALUATION_CURRENCY',
          ),
        });
      }
    }
  };
  walk(API_SRC);
  return found;
}

/** The text between an opening `(` already consumed and the `)` that closes it. */
function callArgument(source: string, from: number): string {
  let depth = 0;
  for (let i = from; i < source.length; i++) {
    const c = source[i]!;
    if (c === '(' || c === '{' || c === '[') depth++;
    else if (c === ')' || c === '}' || c === ']') {
      if (depth === 0) return source.slice(from, i);
      depth--;
    }
  }
  throw new Error(`unbalanced call argument at ${from}`);
}

/** Why a read does not name the constant in its own argument. */
const UNFILTERED_REASON: Record<string, string> = {
  'accounts/accounts.service.ts':
    'deathDayOf looks for the last day a quote of any kind exists, to date a line the ' +
    'reader declares worth nothing. It reads a date and never a price, and the currency ' +
    'is precisely what must not narrow it: an American share delisted in March last ' +
    'quoted in March, in dollars, and that day is the answer. Filtering on EUR would ' +
    'date the death of every foreign line to today instead.',
  'accounts/valuation.service.ts':
    'latestPriceMap narrows on an OR list of {assetId, date, currency} triples, and the ' +
    'groupBy three lines above builds them with VALUATION_CURRENCY, so a foreign-currency ' +
    'row is out before this statement runs.',
  'data-io/data-io.service.ts':
    'exportPrices carries every row of the assets a reader reaches, whatever its currency, ' +
    'and writes the currency onto each point. A backup that dropped them would lose data ' +
    'no source can be asked for again.',
  'data-io/wipe.service.ts':
    'the financial erasure counts the points it is about to take, and naming the constant ' +
    'here would be the defect rather than the fix: a reader told that everything went ' +
    'would be shown a count short of the truth, and their dollar-quoted series would ' +
    'still be standing behind it. It values nothing, so no foreign row can reach a total.',
};

describe('who reads a price filed in another currency', () => {
  it('names the constant on every read that values something', () => {
    const reads = priceHistoryReads();

    expect(reads).toEqual([
      { file: 'accounts/account-performance.service.ts', verb: 'findMany', filters: true },
      { file: 'accounts/accounts.service.ts', verb: 'findFirst', filters: false },
      { file: 'accounts/snapshots.service.ts', verb: 'findMany', filters: true },
      { file: 'accounts/valuation.service.ts', verb: 'groupBy', filters: true },
      { file: 'accounts/valuation.service.ts', verb: 'findMany', filters: false },
      { file: 'api-keys/public-api.controller.ts', verb: 'findMany', filters: true },
      { file: 'data-io/data-io.service.ts', verb: 'findMany', filters: false },
      { file: 'data-io/wipe.service.ts', verb: 'count', filters: false },
      { file: 'movements/movements.service.ts', verb: 'groupBy', filters: true },
      { file: 'movements/movements.service.ts', verb: 'findMany', filters: true },
      { file: 'positions/positions.service.ts', verb: 'findMany', filters: true },
      { file: 'positions/positions.service.ts', verb: 'findMany', filters: true },
      { file: 'positions/quote-refresh.service.ts', verb: 'findFirst', filters: true },
    ]);

    // Nine of the thirteen statements narrow on the constant. The other four are the ones
    // the reasons below explain, and none of them can put a foreign row into a total.
    expect(reads.filter((r) => r.filters)).toHaveLength(9);
    for (const read of reads.filter((r) => !r.filters)) {
      expect(UNFILTERED_REASON[read.file]).toBeTruthy();
    }
  });

  it('sees the export, which a grep on the file cannot', () => {
    const source = readFileSync(join(API_SRC, 'data-io/data-io.service.ts'), 'utf8');
    // A deliberate NUL, used as a separator inside a composite map key, and the byte
    // that makes command-line greps call this file binary and skip it whole.
    expect(source).toContain('\u0000');
    expect(source).toContain('priceHistory.findMany');
    expect(source).not.toContain('VALUATION_CURRENCY');
  });

  it('answers no on a quote the valuation cannot read', () => {
    expect(VALUATION_CURRENCY).toBe('EUR');
    expect(isValuationCurrency('EUR')).toBe(true);
    // Yahoo quotes London in pence, and the case is what tells the two apart.
    expect(isValuationCurrency('GBp')).toBe(false);
    expect(isValuationCurrency('USD')).toBe(false);
  });
});
