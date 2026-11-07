import { describe, it, expect } from 'vitest';
import ts from 'typescript';
import { VALUATION_CURRENCY, isValuationCurrency } from './valuation-currency';
import { sources } from './sources';

/**
 * Which reads of `PriceHistory` keep a non-euro row out of their answer, and which one
 * deliberately does not.
 *
 * "Every reader of `PriceHistory` filters on this constant" is a claim about the whole
 * table, and the export falsifies it: `DataIoService.exportPrices` reads every row of the
 * assets a reader reaches, whatever currency it is filed in, and carries the currency
 * into the file. That is the right behaviour for a backup, so what a price arriving in
 * dollars, pence or francs is kept out of is the totals, not the table.
 *
 * This file pins both halves against the sources rather than against a memory of them:
 * every read call is listed with whether its argument names the constant, and every
 * entry that does not carries the reason. A read losing its filter flips its flag, a new
 * read that nobody thought about is absent from the list, and both are red.
 *
 * Read off the syntax tree. The version that scanned the text for a balanced `)` was a
 * bracket counter over a file it did not parse, so it was sensitive to how the characters
 * were spelled rather than to what they mean: the quality review rewrote one raw NUL byte
 * of data-io.service.ts as `\u0000`, which is the same string at runtime, and this file
 * turned red on a change that changes nothing.
 */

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
 * A read is "filtered" when the constant is named inside the call's own argument, or
 * inside the SQL of a `$queryRaw` over the table. Recording the raw fact and giving the
 * reason next to it is what keeps the list checkable.
 */
function priceHistoryReads(): Read[] {
  const found: Read[] = [];
  for (const { file, text } of sources().sort((a, b) => a.file.localeCompare(b.file))) {
    const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
    const visit = (node: ts.Node) => {
      const verb = readVerbOf(node);
      if (verb) found.push({ file, verb, filters: namesTheConstant(node as ts.CallExpression) });
      if (isRawPriceRead(node))
        found.push({ file, verb: '$queryRaw', filters: namesTheConstant(node.template) });
      ts.forEachChild(node, visit);
    };
    visit(source);
  }
  return found;
}

/** `<anything>.priceHistory.<verb>(...)`, when the verb answers with rows. */
function readVerbOf(node: ts.Node): string | undefined {
  if (!ts.isCallExpression(node) || !ts.isPropertyAccessExpression(node.expression))
    return undefined;
  const access = node.expression;
  const owner = access.expression;
  if (!ts.isPropertyAccessExpression(owner) || owner.name.text !== 'priceHistory') return undefined;
  return READ_VERBS.has(access.name.text) ? access.name.text : undefined;
}

/** `<anything>.$queryRaw<…>\`…\`` whose SQL names the price table. */
function isRawPriceRead(node: ts.Node): node is ts.TaggedTemplateExpression {
  return (
    ts.isTaggedTemplateExpression(node) &&
    ts.isPropertyAccessExpression(node.tag) &&
    node.tag.name.text === '$queryRaw' &&
    node.template.getText().includes('"PriceHistory"')
  );
}

/** Whether the constant is named anywhere inside the call's arguments or SQL template. */
function namesTheConstant(call: ts.CallExpression | ts.TemplateLiteral): boolean {
  let found = false;
  const visit = (node: ts.Node) => {
    if (ts.isIdentifier(node) && node.text === 'VALUATION_CURRENCY') found = true;
    else ts.forEachChild(node, visit);
  };
  if (ts.isCallExpression(call)) for (const argument of call.arguments) visit(argument);
  else visit(call);
  return found;
}

/** Why a read does not name the constant in its own argument. */
const UNFILTERED_REASON: Record<string, string> = {
  'accounts/accounts.service.ts':
    'deathDayOf looks for the last day a quote of any kind exists, to date a line the ' +
    'reader declares worth nothing. It reads a date and never a price, and the currency ' +
    'is precisely what must not narrow it: an American share delisted in March last ' +
    'quoted in March, in dollars, and that day is the answer. Filtering on EUR would ' +
    'date the death of every foreign line to today instead. upsertTokenAsset copies a ' +
    "token's whole series onto the asset its line moves to, and values nothing: a currency " +
    'left behind would be a point lost.',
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
      { file: 'accounts/accounts.service.ts', verb: 'findMany', filters: false },
      { file: 'accounts/accounts.service.ts', verb: 'findFirst', filters: false },
      { file: 'accounts/counted-cost.ts', verb: '$queryRaw', filters: true },
      { file: 'accounts/snapshots.service.ts', verb: 'findMany', filters: true },
      { file: 'admin/quotes.service.ts', verb: 'findFirst', filters: true },
      { file: 'api-keys/public-api.controller.ts', verb: 'findMany', filters: true },
      { file: 'data-io/data-io.service.ts', verb: 'findMany', filters: false },
      { file: 'data-io/wipe.service.ts', verb: 'count', filters: false },
      { file: 'movements/movements.service.ts', verb: 'groupBy', filters: true },
      { file: 'movements/movements.service.ts', verb: 'findMany', filters: true },
      { file: 'positions/positions.service.ts', verb: '$queryRaw', filters: true },
      { file: 'positions/positions.service.ts', verb: 'findMany', filters: true },
      { file: 'positions/quote-refresh.service.ts', verb: 'findFirst', filters: true },
    ]);

    // Ten of the thirteen statements narrow on the constant. The other three are the ones
    // the reasons below explain, and none of them can put a foreign row into a total.
    expect(reads.filter((r) => r.filters)).toHaveLength(10);
    for (const read of reads.filter((r) => !r.filters)) {
      expect(UNFILTERED_REASON[read.file]).toBeTruthy();
    }
  });

  it('sees the export, which the list above has to reach', () => {
    // The longest file of the API, and the one whose read of the price table is
    // deliberately unfiltered: an export carries what the reader stored, currency
    // included, and narrowing it would drop rows off a backup. It also holds a raw NUL
    // byte, which makes every grep in this repository call it binary and say nothing, so
    // it is the one file whose presence in the walk is worth asserting on its own.
    const exportRead = priceHistoryReads().filter((r) => r.file === 'data-io/data-io.service.ts');
    expect(exportRead).toEqual([
      { file: 'data-io/data-io.service.ts', verb: 'findMany', filters: false },
    ]);
  });

  it('answers no on a quote the valuation cannot read', () => {
    expect(VALUATION_CURRENCY).toBe('EUR');
    expect(isValuationCurrency('EUR')).toBe(true);
    // Yahoo quotes London in pence, and the case is what tells the two apart.
    expect(isValuationCurrency('GBp')).toBe(false);
    expect(isValuationCurrency('USD')).toBe(false);
  });
});
