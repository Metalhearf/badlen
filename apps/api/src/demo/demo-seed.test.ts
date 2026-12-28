import { describe, it, expect, vi } from 'vitest';
import type { Locale } from '@badlen/shared';
import { DemoSeedService } from './demo-seed.service';
import type { Db } from '../prisma/db';
import { emptyDatabase } from '../common/test-db';
import type { ConfigService } from '@nestjs/config';
import type { AppConfig } from '../config/configuration';
import { INVESTED_KINDS, projectOngoingCharges } from '../fees/projection';
import {
  buildDemoModel,
  ETF_TER,
  FUND_TER,
  LDDS_DEPOSIT,
  LIVRET_A_DEPOSIT,
  ORDER_FEE_MIN,
  ORDER_FEE_PCT,
  PEA_MONTHLY,
} from './demo-model';
import {
  compareAmounts,
  goalTrajectory,
  subtractAmounts,
  sumAmounts,
  monthsToCover,
  type ContributionFrequency,
} from '@badlen/shared';
import { sources } from '../common/sources';

/**
 * What the two `source` columns really carry, `Trade.source` and `Transaction.source`.
 *
 * Both schema comments enumerated values the product never writes, and the seeding below
 * is the counter-example each time: it is the only writer of the first, and it is the
 * writer the second forgot.
 *
 * `Trade.source` was given as `pp|boursedirect|manual` from the day the model arrived, and
 * no code outside a test fixture has ever written any of the three. The seeding writes
 * `demo`, so a reader who trusted the enumeration would have branched on values the
 * database never holds and would have missed the only one it does.
 *
 * `Transaction.source` was given as "a parser / mapping profile id, 'import', or 'manual'".
 * The parser id never existed, and the seeding leaves the column out of its `createAndCount`
 * altogether, so every operation of the demonstration portfolio, the largest set of rows
 * the product ever writes into that table, carries null: the shape the enumeration did not
 * mention at all.
 */

interface Row {
  [key: string]: unknown;
}

/** The tables the seeding writes, by the name each case reads them under. */
const TABLES = {
  category: 'Category',
  asset: 'Asset',
  priceHistory: 'PriceHistory',
  account: 'Account',
  holding: 'Holding',
  manualBalance: 'ManualBalance',
  trade: 'Trade',
  transaction: 'Transaction',
  netWorthSnapshot: 'NetWorthSnapshot',
  goal: 'Goal',
  lifeEvent: 'LifeEvent',
} as const;

/** The demonstration seeded into an empty database, every table it writes read back whole. */
async function seed(locale: Locale = 'fr') {
  const { db, seed: insert, sql } = await emptyDatabase();
  await insert('User', [
    { id: 'demo-user', email: 'demo@example.test', username: 'demo', passwordHash: 'x' },
  ]);
  const service = new DemoSeedService(db, { get: () => locale } as unknown as ConfigService<
    AppConfig,
    true
  >);
  await (service as unknown as { seedData: (id: string) => Promise<void> }).seedData('demo-user');
  const rows: Record<string, Row[]> = {};
  for (const [key, model] of Object.entries(TABLES)) {
    // In the order the seeding wrote them, which no column holds and the language case
    // pairs two seedings by. The tables were emptied and the seeding neither updates nor
    // deletes these rows, so the heap holds them in that order.
    const order = await sql<{ id: string }>(`SELECT id FROM "${model}" ORDER BY ctid`);
    // Read through the client, as a service reads them: `pg` would take a timestamp for
    // local time and move every date by the machine's offset.
    const read = db.orm.public[model] as unknown as { all(): Promise<Row[]> };
    const byId = new Map((await read.all()).map((row) => [row.id, row]));
    rows[key] = order.map(({ id }) => byId.get(id)!);
  }
  return rows;
}

/** A call at the top level of a query chain: its verb and the text between its parentheses. */
interface Call {
  name: string;
  args: string;
}

/** Comments out first, so the prose of a service cannot be counted as code. */
const stripComments = (text: string) =>
  text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^[ \t]*\/\/.*$/gm, '');

/** Past the parenthesis that closes the one opening at `open`. */
function closing(text: string, open: number): number {
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    if (text[i] === '(') depth++;
    else if (text[i] === ')' && --depth === 0) return i + 1;
  }
  return text.length;
}

/** The expression a query is written as from `start`: names, calls and the steps between. */
function chainAt(text: string, start: number): string {
  let i = start;
  for (;;) {
    while (/[\w.]/.test(text[i] ?? '')) i++;
    if (text[i] === '(') i = closing(text, i);
    const next = /^\s*\./.exec(text.slice(i));
    if (!next) return text.slice(start, i);
    i += next[0].length;
  }
}

/** The calls a chain makes at its own level, each with its arguments kept whole. */
function callsOf(chain: string): Call[] {
  const calls: Call[] = [];
  for (let i = 0; i < chain.length;) {
    const m = /^\.(\w+)\(/.exec(chain.slice(i));
    if (m) {
      const end = closing(chain, i + m[0].length - 1);
      calls.push({ name: m[1]!, args: chain.slice(i + m[0].length, end - 1) });
      i = end;
    } else if (chain[i] === '(') i = closing(chain, i);
    else i++;
  }
  return calls;
}

/** The calls that send a query; one built without any is a filter waiting to be used. */
const FINISHERS = new Set([
  'all',
  'first',
  'aggregate',
  'groupBy',
  'create',
  'createAll',
  'createAndCount',
  'updateAll',
  'updateFirst',
  'updateAndCount',
  'upsert',
  'deleteAll',
  'deleteFirst',
  'deleteAndCount',
]);

/**
 * Every query of one table in the API, as the calls its chain makes. A filter held in a
 * variable, or handed out by a method returning it, is followed to each place it is sent,
 * so a count and a read built on one filter are two queries, as they are two statements.
 */
function queriesOf(model: string): Array<{ file: string; calls: Call[] }> {
  const found: Array<{ file: string; calls: Call[] }> = [];
  for (const source of sources()) {
    const { file } = source;
    const text = stripComments(source.text);
    // `const { Trade } = this.db.orm.public` names the table without the chain.
    const destructured = new RegExp(
      `\\{[^}]*\\b${model}\\b[^}]*\\}\\s*=\\s*[\\w.]*\\borm\\.public\\b`,
    ).test(text);
    const roots = new RegExp(
      `(?<![\\w.])(?:[\\w.]*\\borm(?:\\.public)?\\.)?${model}(?=\\.\\w+\\()`,
      'g',
    );
    for (const root of text.matchAll(roots)) {
      if (!root[0].includes('orm.') && !destructured) continue;
      const calls = callsOf(chainAt(text, root.index));
      const before = text.slice(0, root.index);
      const held = /\bconst (\w+) =\s*$/.exec(before)?.[1];
      const handedOut = /(\w+)\([^()]*\)\s*\{\s*return\s*$/.exec(before)?.[1];
      const uses = calls.some((c) => FINISHERS.has(c.name))
        ? null
        : held
          ? new RegExp(`(?<![\\w.])${held}(?=\\s*\\.)`, 'g')
          : handedOut
            ? new RegExp(`\\bthis\\.${handedOut}\\(\\)`, 'g')
            : null;
      if (!uses) {
        found.push({ file, calls });
        continue;
      }
      for (const use of text.matchAll(uses)) {
        found.push({ file, calls: [...calls, ...callsOf(chainAt(text, use.index))] });
      }
    }
  }
  return found;
}

describe('Trade.source, what the application writes into it', () => {
  it('writes demo and nothing else, on every lot of the sample portfolio', async () => {
    const rows = await seed();
    // Not an empty guard: the seeding really lays lots down, and it is the only writer.
    expect(rows.trade!.length).toBeGreaterThan(10);
    expect([...new Set(rows.trade!.map((t) => t.source))]).toEqual(['demo']);
    // The other names the schema comment gives. `manual` is written, by LotsService when
    // the reader types a lot, and never here: the seeding is not a reader typing. The
    // other two arrived with the model and no code has ever written either.
    for (const other of ['pp', 'boursedirect', 'manual']) {
      expect(rows.trade!.some((t) => t.source === other)).toBe(false);
    }
  });

  it('is read by few: every query but the export and the opening-lot lists narrows past it', () => {
    // Each read of the lot table in the API, its calls taken by balancing parentheses, so
    // a `select` and the include beside it are kept whole.
    const WRITES = /^(create|update|upsert|delete)/;
    const reads = queriesOf('Trade').filter((q) => !q.calls.some((c) => WRITES.test(c.name)));
    const selects = (q: (typeof reads)[number]) => q.calls.filter((c) => c.name === 'select');
    // Not an empty guard: several readers, all but one naming their columns.
    expect(reads.length).toBeGreaterThanOrEqual(5);
    // No group-by: the positions page reads the lots themselves rather than grouping them
    // to find the earliest buy per asset, because it needs the quantity at each drawn day,
    // and a group keyed on the asset credits two lines of one security with each other's lots.
    expect(reads.filter((r) => r.calls.some((c) => c.name === 'groupBy'))).toEqual([]);
    // A count brings back no column at all, so it is narrow by construction rather than
    // by naming its columns: the financial erasure counts the lots it is about to take, and
    // the movement list counts them to say how much of a perimeter's past it left out.
    // Neither could read this one if it wanted to. Nor can the lot creation, which counts a
    // line's lots to know whether its typed figures still stand alone.
    const counted = reads.filter((r) => r.calls.some((c) => c.name === 'aggregate'));
    expect(counted.map((r) => r.file)).toEqual([
      'data-io/wipe.service.ts',
      'movements/movements.service.ts',
      'positions/lots.service.ts',
    ]);
    // Whole rows are read in one place only, the restore, which counts the lots the
    // account already holds and carries the column back in without ever looking at it.
    const wide = reads.filter((r) => !counted.includes(r) && !selects(r).length).map((r) => r.file);
    expect([...new Set(wide)]).toEqual(['data-io/data-io.service.ts']);
    // Three queries name this column: the export, which carries what wrote a lot back out,
    // and the two lists that tell the opening lot from an order the reader placed. Every
    // other read narrows past it rather than branching on a value the database never holds.
    const naming = reads.filter((r) => selects(r).some((c) => /'source'/.test(c.args)));
    expect(naming.map((r) => r.file).sort()).toEqual([
      'data-io/data-io.service.ts',
      'movements/movements.service.ts',
      'positions/positions.service.ts',
    ]);
  });
});

/**
 * Which accounts of the sample portfolio really carry dated lots. The crypto side's
 * absence from AnalyticsService's return math is not "they have no Trade lots": the coins
 * are the second-best covered accounts of the only portfolio the product ever lays lots
 * into. Their absence is a matter of which breakdown
 * bucket their value sits in, which analytics.service.test.ts holds from the other end.
 */
describe('the accounts the seeded lots land on', () => {
  it('gives the two coins three dated buys each, and the crowdlending line none', async () => {
    const rows = await seed();
    const typeOf = new Map(rows.account!.map((a) => [a.id as string, a.type as string]));
    const lotsByType = new Map<string, number>();
    for (const t of rows.trade!) {
      const type = typeOf.get(t.accountId as string)!;
      lotsByType.set(type, (lotsByType.get(type) ?? 0) + 1);
    }

    // A type joining the lots or leaving them fails here, crypto_wallet included.
    expect([...lotsByType.keys()].sort()).toEqual(['av', 'crypto_wallet', 'cto', 'pea']);
    // Three buys a coin, two coins, spread over the cycles by demo-model.ts.
    expect(lotsByType.get('crypto_wallet')).toBe(6);
    // The account that really has no lot, and it is not a crypto one: it is valued by a
    // manual balance, holds no line, and is excluded from the return math all the same.
    expect(rows.account!.some((a) => a.type === 'crowdlending')).toBe(true);
    expect(lotsByType.get('crowdlending')).toBeUndefined();
    // Every lot names the account it was bought on, so the mapping above hides nothing.
    expect(rows.trade!.every((t) => typeOf.has(t.accountId as string))).toBe(true);
  });
});

/**
 * What the fees screen has to read on the demonstration account.
 *
 * With no ongoing charge in the seeding, `/frais` opens on its own fallback: the average
 * is null, every fund line prints a dash, and the copy tells the visitor that no ongoing
 * charge has been entered, on the page whose whole argument is showing what a portfolio
 * costs to hold. The rates alone would go unnoticed the day one is dropped, so the case
 * below rebuilds the page's own reading from the rows the seeding wrote and asserts it
 * says something.
 */
describe('the ongoing charges of the demonstration portfolio', () => {
  it('declares a rate on the two funds and on nothing else', async () => {
    const rows = await seed();
    const byName = new Map(rows.asset!.map((a) => [a.name as string, a]));
    // The five lines the model carries, so a line joining or leaving fails here.
    expect([...byName.keys()].sort()).toEqual([
      'Air Solide',
      'Bitcoin',
      'Ethereum',
      'Fonds Multisupport Prudent',
      'Mappemonde Actions UCITS ETF',
    ]);
    expect(String(byName.get('Mappemonde Actions UCITS ETF')!.ter)).toBe('0.2');
    expect(String(byName.get('Fonds Multisupport Prudent')!.ter)).toBe('1.6');
    // A share and a coin declare nothing rather than a zero: the column is left null,
    // which is what keeps them out of the average instead of pulling it down.
    for (const name of ['Air Solide', 'Bitcoin', 'Ethereum']) {
      expect(byName.get(name)!.ter, name).toBeNull();
    }
  });

  it('gives the fees page an average and a projection rather than its fallback', async () => {
    const rows = await seed();
    // Each line's value, read the way the page reads it: the quantity the seeding wrote,
    // at the newest price it published for that asset.
    const latest = new Map<string, number>();
    const latestDate = new Map<string, number>();
    for (const p of rows.priceHistory!) {
      const id = p.assetId as string;
      const at = (p.date as Date).getTime();
      if ((latestDate.get(id) ?? -Infinity) >= at) continue;
      latestDate.set(id, at);
      latest.set(id, Number(p.price));
    }
    const quantityOf = new Map(rows.holding!.map((h) => [h.assetId as string, Number(h.quantity)]));
    const lines = rows
      .asset!.filter((a) => INVESTED_KINDS.includes(a.kind as string))
      .map((a) => ({
        value: quantityOf.get(a.id as string)! * latest.get(a.id as string)!,
        ter: a.ter != null ? Number(a.ter) : null,
      }));
    // The three invested lines, all three valued: none of them sits outside the base.
    expect(lines.length).toBe(3);
    expect(lines.every((l) => l.value > 0)).toBe(true);

    const { avgTer, ratedValue, investedValue, projected } = projectOngoingCharges(lines);
    // Not the fallback: the average is stated, and it sits between the two rates because
    // it is weighted by what each fund is worth.
    expect(avgTer).not.toBeNull();
    expect(avgTer!).toBeGreaterThan(0.2);
    expect(avgTer!).toBeLessThan(1.6);
    // The share is in the base and out of the average, which is the case the rule warns
    // about: some of the invested euros are projected at a rate no line declares.
    expect(ratedValue.lt(investedValue)).toBe(true);
    // And twenty years of it is a figure worth printing, not a rounding of zero. The
    // portfolio carries enough to make that a number a reader stops on rather than one
    // they skip past, which is the whole reason the demonstration invests at all.
    expect(projected.years).toBe(20);
    expect(projected.amount).toBeGreaterThan(4_000);
  });

  it('makes the expensive contract the line that costs the most, not the largest one', () => {
    // The reading the page is for, held on the seeded rows: the life insurance is worth a
    // fraction of the index fund and costs more than it every year. Stated as the relation
    // between the two, so the market curve moving under the demonstration cannot break it.
    const model = buildDemoModel(new Date());
    const etfCost = model.valueNow.etf * (ETF_TER / 100);
    const fundCost = model.valueNow.fund * (FUND_TER / 100);
    expect(model.valueNow.fund).toBeLessThan(model.valueNow.etf / 2);
    expect(fundCost).toBeGreaterThan(etfCost * 2);
  });
});

/**
 * The brokerage the fees page adds up, and the column it does not read.
 *
 * A line carrying dated orders is read off those orders, so a figure typed into
 * `Holding.feesTotal` reaches no screen: state the brokerage there and nowhere else and
 * the page's first number is "0,00 EUR paid" on a portfolio with sixteen years of buys
 * behind it.
 */
describe('the brokerage of the demonstration portfolio', () => {
  it('states a fee on every order and a typed total on no line', async () => {
    const rows = await seed();
    expect(rows.trade!.every((t) => t.fee != null)).toBe(true);
    const paid = rows.trade!.reduce((s, t) => s + Number(t.fee), 0);
    // The order of magnitude the page has to reach: a couple of hundred euros of
    // brokerage over the portfolio's whole life.
    expect(paid).toBeGreaterThan(150);
    expect(paid).toBeLessThan(400);
    // And the column the reading ignores stays unstated rather than holding a second answer.
    expect(rows.holding!.every((h) => h.feesTotal === null)).toBe(true);
  });

  it('bills the smallest orders at the minimum ticket', async () => {
    const rows = await seed();
    const fees = rows.trade!.map((t) => Number(t.fee));
    // Not an empty guard: the smallest instalments and the coin buys move a few dozen
    // euros each, so the rate alone would bill them in cents and the floor is the only
    // thing they meet. Both billing cases are a real part of the history rather than an
    // exception a visitor has to hunt for.
    expect(fees.filter((f) => f === ORDER_FEE_MIN).length).toBeGreaterThan(20);
    expect(fees.filter((f) => f > ORDER_FEE_MIN).length).toBeGreaterThan(20);
    expect(Math.min(...fees)).toBe(ORDER_FEE_MIN);
    // Every fee is either the floor or the rate on the order it was paid for, to the cent.
    for (const t of rows.trade!) {
      const rate = Math.round(Number(t.amount) * ORDER_FEE_PCT) / 100;
      expect(Number(t.fee)).toBeCloseTo(Math.max(ORDER_FEE_MIN, rate), 2);
    }
  });

  /**
   * The card that shows what each year cost, rebuilt from the seeded orders.
   *
   * It is dated off them and off nothing else here, since no operation of the
   * demonstration carries a fee or a tax. A portfolio bought with one standing order that
   * never moved would draw ten identical bars, which teaches a reader nothing about their
   * own; these are the household's, and they differ because its orders did.
   */
  it('gives that page a bar per year, and years that differ', async () => {
    const rows = await seed();
    const years = new Map<number, number>();
    for (const t of rows.trade!) {
      const y = (t.date as Date).getUTCFullYear();
      years.set(y, (years.get(y) ?? 0) + Number(t.fee));
    }
    expect(years.size).toBeGreaterThanOrEqual(10);
    // The running year is left out: it holds only the months already gone.
    const closed = [...years.entries()]
      .filter(([y]) => y < new Date().getUTCFullYear())
      .map(([, fees]) => fees);
    expect(new Set(closed.map((f) => f.toFixed(2))).size).toBeGreaterThan(closed.length / 2);
    expect(Math.max(...closed)).toBeGreaterThan(Math.min(...closed) * 2);
  });
});

/**
 * Every operation of the demonstration is filed, and the seeding names the categories the
 * way the ruleset does: by their seed key.
 *
 * Naming them by their French label, three lines under the call that seeds those labels,
 * works right up until a default name is reworded: `catId` then answers null, the
 * operations arrive uncategorized, and the donut, the budget and the breakdown of the
 * showcase hold nothing at all, in silence. The lookup throws on a key the tree does not
 * carry, and this is the assertion that the result is filed.
 */
describe('the categories of the demonstration portfolio', () => {
  it('files every operation it writes', async () => {
    const rows = await seed();
    expect(rows.transaction!.length).toBeGreaterThan(150);
    expect(rows.transaction!.filter((t) => !t.categoryId)).toEqual([]);
  });
});

describe('Transaction.source, what the application writes into it', () => {
  it('leaves every operation of the demonstration portfolio without a provenance', async () => {
    const rows = await seed();
    // Not an empty guard: eighteen months of a checking account, laid down in one call.
    expect(rows.transaction!.length).toBeGreaterThan(150);
    // The column is not set to null, it is absent from the payload, which is the reason
    // the enumeration never had a chance to name the value the rows end up carrying.
    expect(rows.transaction!.every((t) => t.source === null)).toBe(true);
    // In particular not the two labels the enumeration did give, and not the one the
    // same seeding writes onto the lots twenty lines higher.
    for (const label of ['import', 'manual', 'demo']) {
      expect(rows.transaction!.some((t) => t.source === label)).toBe(false);
    }
  });

  it('is written from four places, and only two of them name a label', () => {
    // A write that can set the column: one making a row, or an update naming it. The
    // others move a category or a figure, and provenance is out of their reach.
    const CREATES = new Set(['create', 'createAll', 'createAndCount', 'upsert']);
    const UPDATES = new Set(['updateAll', 'updateFirst', 'updateAndCount']);
    const writers = new Set(
      queriesOf('Transaction')
        .filter((q) =>
          q.calls.some(
            (c) => CREATES.has(c.name) || (UPDATES.has(c.name) && /\bsource\b/.test(c.args)),
          ),
        )
        .map((q) => q.file),
    );
    // A quoted literal handed to a `source` key, comments stripped first so the corrected
    // schema comment and the prose of a service cannot be counted as code.
    const literals = (code: string) =>
      [...code.matchAll(/\bsource:\s*'([^']*)'/g)].map((m) => m[1]);

    const byFile = new Map<string, string[]>();
    for (const { file, text } of sources()) {
      if (writers.has(file)) byFile.set(file, literals(stripComments(text)));
    }

    // A fifth writer joining the table fails here, and one leaving fails too.
    expect([...byFile.keys()].sort()).toEqual([
      'data-io/data-io.service.ts',
      'demo/demo-seed.service.ts',
      'import/import.service.ts',
      'transactions/transactions.service.ts',
    ]);
    // The two labels the product really writes, each from one place.
    expect(byFile.get('import/import.service.ts')).toEqual(['import']);
    expect(byFile.get('transactions/transactions.service.ts')).toEqual(['manual']);
    // The seeding names one label in the whole file, and the case above proves it lands
    // on the lots and never on the operations.
    expect(byFile.get('demo/demo-seed.service.ts')).toEqual(['demo']);
    // The restore names none: it carries back whatever the file said, unvalidated, which
    // is why the column can hold a string no writer in this repository produces.
    expect(byFile.get('data-io/data-io.service.ts')).toEqual([]);
    // And no writer anywhere hands the column a parser or mapping-profile id: there are
    // no mapping profiles in the schema for it to name.
    expect([...byFile.values()].flat().sort()).toEqual(['demo', 'import', 'manual']);
  });
});

/**
 * The guard the demonstration was missing, and the reason this file is where it lives.
 *
 * The model can be held to whatever it publishes, but nothing there knows how many accounts
 * the seeding creates or which run each of them is handed. That pairing is made here, one
 * line per account, and it is exactly the pairing that was wrong: seven accounts were
 * created and given one balance each, so seven screens opened on "no history over this
 * period" while the model already knew what those accounts had been worth every month.
 *
 * So the question is asked of the rows rather than of the code: an account the seeding
 * writes has either lines somebody prices or a run of dated balances, and an eighth account
 * added tomorrow with a single figure reddens this without anyone having to remember.
 */
describe('every account the demonstration seeds', () => {
  it('has a history to draw, either priced lines or a run of dated balances', async () => {
    const rows = await seed();
    // Not an empty guard: the portfolio really is a dozen accounts wide.
    expect(rows.account!.length).toBeGreaterThan(10);
    for (const account of rows.account!) {
      const name = String(account.name);
      const lines = rows.holding!.filter((h) => h.accountId === account.id).length;
      const days = new Set(
        rows
          .manualBalance!.filter((b) => b.accountId === account.id)
          .map((b) => (b.date as Date).toISOString().slice(0, 10)),
      );
      // A line is priced day by day, so one line is already a curve. A typed balance is a
      // value: it takes two of them on two days to be a history, which is the threshold
      // `PerformanceRow` draws at and the one `MovementsTab` reads a step between.
      expect(lines > 0 || days.size > 1, `${name}: ${lines} lignes, ${days.size} soldes`).toBe(
        true,
      );
    }
  });

  it('states what its platform charges on some of them and stays silent on the others', async () => {
    const rows = await seed();
    // Four states: euros, a rate, a declared zero, and nothing said. The Frais page tells
    // them apart and had only ever been shown the last one, so its whole platform card
    // read "Non renseigné" thirteen times over.
    const declared = (field: string) =>
      rows.account!.filter((a) => a[field] !== undefined && a[field] !== null);
    expect(declared('platformFeeAnnual').some((a) => Number(a.platformFeeAnnual) > 0)).toBe(true);
    expect(declared('platformFeeAnnual').some((a) => Number(a.platformFeeAnnual) === 0)).toBe(true);
    expect(declared('platformFeeAnnualPct')).toHaveLength(1);
    expect(
      declared('platformFeeAnnual').length + declared('platformFeeAnnualPct').length,
    ).toBeLessThan(rows.account!.length);
  });
});

/**
 * The goals of the demonstration, read back as the goals page would read them.
 *
 * The page draws two things and the seeding has to show both. A goal's **standing** is
 * where it is in its own life, and `reached` is the one that needs money behind it. Its
 * **trajectory** is the subtraction between the rhythm its reader stated and the date
 * they set, which exists only while the goal is still running.
 *
 * Nothing below reads the seeding's own figures back: each state is recomputed from the
 * rows, with the same shared primitives the web app projects with, so a target or a
 * contribution edited in the seeding changes an answer here rather than being echoed.
 * The threshold between on time and a thin margin is `goalTrajectory`'s, the one both
 * halves of the product read.
 */
describe('the goals of the demonstration', () => {
  /** What an account is worth today: the last balance the seeding typed on it. */
  const valueOf = (rows: Record<string, Row[]>, accountId: string): string => {
    const points = rows.manualBalance!.filter((b) => b.accountId === accountId);
    expect(points.length, 'a goal funded by an account with no typed balance').toBeGreaterThan(0);
    const last = points.reduce((a, b) => ((a.date as Date) > (b.date as Date) ? a : b));
    return String(last.balance);
  };

  /** The month index a date falls in, so two months can be subtracted. */
  const monthIndex = (d: Date) => d.getUTCFullYear() * 12 + d.getUTCMonth();

  /** What the linked accounts hold against the target, which is `fundingOf`'s own sign. */
  const fundingStateOf = (rows: Record<string, Row[]>, goal: Row) => {
    const funded = sumAmounts((goal.accountIds as string[]).map((id) => valueOf(rows, id)));
    const sign = compareAmounts(funded, String(goal.targetAmount));
    return sign > 0 ? 'over' : sign === 0 ? 'met' : 'under';
  };

  /**
   * The one label the row writes beside the name, which is what a reader actually sees.
   *
   * It is the same two-step the page makes: the standing first, and then, for a goal
   * still running and only for one, the trajectory that speaks in its place. `none` is
   * the running goal with nothing to project, and it must not become a state of its own.
   *
   * A passed date is read from the horizon and the day the goal was created, exactly as
   * `standingOf` reads it, so a seeding that moved either end would be caught here rather
   * than on the screen.
   */
  const readingOf = (rows: Record<string, Row[]>, goal: Row, today: Date) => {
    const funded = sumAmounts((goal.accountIds as string[]).map((id) => valueOf(rows, id)));
    const target = String(goal.targetAmount);
    // Reached wins over every other standing, over-funded and exactly on target alike:
    // the row draws no difference between the two, and `Surfinancé` belongs to the
    // cushion card, which is the only thing on the page that writes a funding state down.
    if (compareAmounts(funded, target) >= 0) return 'reached';
    if (goal.horizonMonths === null) return 'undated';
    const created = goal.createdAt as Date;
    const due = new Date(
      Date.UTC(created.getUTCFullYear(), created.getUTCMonth() + (goal.horizonMonths as number), 1),
    );
    const monthsLeft = monthIndex(due) - monthIndex(today);
    // Its own date has answered the question, so nothing is projected beside it.
    if (monthsLeft < 0) return 'overdue';
    if (!goal.contributionAmount || !goal.contributionFrequency) return 'none';
    const months = monthsToCover(
      subtractAmounts(target, funded),
      String(goal.contributionAmount),
      goal.contributionFrequency as ContributionFrequency,
    );
    // A rhythm of nothing covers nothing: the same silence as a goal stating none.
    if (months === null) return 'none';
    return goalTrajectory(months, monthsLeft, goal.horizonMonths as number);
  };

  it('holds one goal in each state a project row can be drawn in', async () => {
    const rows = await seed();
    const today = new Date();
    const projects = rows.goal!.filter((g) => g.kind === 'project');
    expect(rows.goal!.filter((g) => g.kind === 'cushion')).toHaveLength(1);

    const read = Object.fromEntries(
      projects.map((g) => [String(g.name), readingOf(rows, g, today)]),
    );
    expect(read).toEqual({
      // A goal stating no rhythm cannot be projected, and the row says so by saying
      // nothing: its standing, its date and its bar, and no projected month at all.
      'Préparer des vacances': 'none',
      'Remplacer le canapé': 'onTime',
      'Rénover les fenêtres': 'close',
      'Sécuriser un apport': 'behind',
      // Green needs money behind it rather than a date: this one's account already holds
      // more than its target, which is the only way a demonstration can show it.
      'Acheter un vélo électrique': 'reached',
      'Changer la voiture': 'overdue',
      'Remplacer le lave-linge': 'undated',
    });
    // Named rather than counted: the assertion above would still pass with two goals
    // sharing a label and one of the seven gone, and the point of the set is that the
    // demonstration shows every one of them.
    expect(new Set(Object.values(read))).toEqual(
      new Set(['none', 'onTime', 'close', 'behind', 'reached', 'overdue', 'undated']),
    );
  });

  /**
   * The eighth state, and the one that is not a row label: `Surfinancé`, which is
   * `funding.state` rather than a standing. The cushion card is the only thing on this
   * page that writes a funding state down, and the demonstration's cushion has to be the
   * one carrying it, since a project row folds over-funded and exactly-on-target into the
   * single `Objectif atteint` above.
   */
  it('shows a cushion holding more than it was asked to hold', async () => {
    const rows = await seed();
    const cushion = rows.goal!.find((g) => g.kind === 'cushion')!;
    expect(fundingStateOf(rows, cushion)).toBe('over');
  });

  /**
   * A passed date that is still passed tomorrow.
   *
   * The demonstration is rebuilt against a new anchor every night, and a goal stores a
   * horizon in months rather than a date, so a row whose date has gone by is the one the
   * re-anchor could heal on its own. It cannot here: `monthDate` counts the creation date
   * back from the same anchor the horizon is then added to, so the gap between the two is
   * a constant number of months. Seeded against two anchors a year apart below, and the
   * gap has to be the same both times.
   */
  it('keeps a passed date the same number of months behind whatever the anchor', async () => {
    /** How many whole months the goal's own date sits behind the anchor it was seeded on. */
    const monthsBehind = async (anchor: Date) => {
      // Only `Date`: the seeding awaits its own writes, and faking the timers those
      // promises are resolved on would hang the run rather than move its clock.
      vi.useFakeTimers({ toFake: ['Date'] });
      try {
        vi.setSystemTime(anchor);
        const rows = await seed();
        const goal = rows.goal!.find((g) => g.name === 'Changer la voiture')!;
        const created = goal.createdAt as Date;
        const due = new Date(
          Date.UTC(
            created.getUTCFullYear(),
            created.getUTCMonth() + (goal.horizonMonths as number),
            1,
          ),
        );
        return monthIndex(anchor) - monthIndex(due);
      } finally {
        // The API suite shares one module registry, so a faked clock left behind here
        // would be the next file's clock too.
        vi.useRealTimers();
      }
    };

    const behind = await monthsBehind(new Date(Date.UTC(2026, 0, 14)));
    // Not an empty guard: the date really is behind the anchor, by whole months.
    expect(behind).toBeGreaterThan(0);
    // A year later, and the same number of months behind: the creation date is counted
    // back from the anchor the horizon is then added to, so the re-anchor moves both ends.
    expect(await monthsBehind(new Date(Date.UTC(2027, 0, 14)))).toBe(behind);
    // And the gap is the arithmetic itself, not a figure that happens to agree twice.
    expect(behind).toBe(36 - 24);
  });

  /**
   * An account funds at most one goal, which is the rule that makes the funded figures
   * add up: the same euros cannot be the cushion and a holiday at once. The API enforces
   * it on the way in and the seeding writes rows straight past that route, so this is the
   * only thing standing between the demonstration and a portfolio twice its own size.
   */
  it('never lets two goals claim the same euros', async () => {
    const rows = await seed();
    const claimed = rows.goal!.flatMap((g) => g.accountIds as string[]);
    expect(claimed.length).toBeGreaterThan(0);
    expect(new Set(claimed).size).toBe(claimed.length);
  });

  /**
   * Every account a goal names is one whose value is a balance somebody typed, and the
   * seeding lands every run on today's figure. A goal funded by a priced line would hold
   * its state at the mercy of the random walk the model draws: the thin margin of
   * `Rénover les fenêtres` is four months wide, and a few hundred euros of market would
   * move it into another band on a re-anchor nobody asked for.
   */
  it('funds its goals from typed balances alone, so a re-anchor moves no state', async () => {
    const rows = await seed();
    const claimed = rows.goal!.flatMap((g) => g.accountIds as string[]);
    for (const id of claimed) {
      const name = String(rows.account!.find((a) => a.id === id)?.name);
      expect(
        rows.holding!.filter((h) => h.accountId === id),
        `${name} holds priced lines`,
      ).toHaveLength(0);
      expect(rows.manualBalance!.filter((b) => b.accountId === id).length, name).toBeGreaterThan(0);
    }
  });

  /**
   * The rhythms the goals declare are money this household could really put aside.
   *
   * A demonstration is read against itself: a thousand euros a month of contributions on
   * a ledger whose operations spend nearly everything that comes in reads as a bug rather
   * than as a plan. The ceiling is computed from that ledger rather than written down
   * here: what the operations leave over on an average month, plus the three standing
   * orders that are themselves savings, since a contribution can be the money already
   * leaving for a livret.
   */
  it('declares no more a month than its own ledger leaves over', async () => {
    const rows = await seed();
    const months = new Set(rows.transaction!.map((t) => (t.date as Date).toISOString().slice(0, 7)))
      .size;
    const net = rows.transaction!.reduce((s, t) => s + Number(t.amount), 0) / months;
    const capacity = net + LIVRET_A_DEPOSIT + LDDS_DEPOSIT + PEA_MONTHLY;
    // Not an empty guard: this household really does live on less than it earns.
    expect(capacity).toBeGreaterThan(0);

    const declared = rows
      .goal!.filter((g) => g.contributionFrequency === 'month')
      .reduce((s, g) => s + Number(g.contributionAmount), 0);
    expect(declared).toBeGreaterThan(0);
    expect(declared).toBeLessThanOrEqual(capacity);
  });
});

/**
 * What the demonstration spells the same way in both languages, and why each one is a
 * name rather than a word.
 *
 * The regulated products keep their French names because that is what they are called:
 * the documentation keeps `PEA`, `CTO` and `assurance-vie` untranslated for the same
 * reason, and renaming one would make the screens wrong rather than English. The
 * securities are invented brands, and a fund is not translated by its investors. The
 * cushion's `name` is its kind and never reaches a screen. Every institution is a parody
 * of a bank rather than a word, and `Restaurant` is simply the same word in both.
 */
const SAME_IN_BOTH = [
  'account: Banque du Toucan',
  'account: Brique par Brique',
  'account: Crowdlending',
  'account: Grimoire',
  'account: LDDS',
  'account: Livret A',
  'account: PEA',
  'account: Parquet Direct',
  'account: Pierre Tranquille',
  'account: SCPI Pierre Tranquille',
  'account: Sérénix',
  'asset: Air Solide',
  'asset: Bitcoin',
  'asset: Ethereum',
  'asset: Fonds Multisupport Prudent',
  'asset: Mappemonde Actions UCITS ETF',
  'goal: cushion',
  'transaction: Restaurant',
];

/**
 * The demonstration is written in the language it is seeded in, and says so twice over.
 *
 * `parity.test.ts` holds the interface's two locale files level by the same rule this
 * uses: two halves that are byte-identical are a translation somebody forgot, unless the
 * pair is declared. Here the two halves are two seedings of the same account, so what it
 * reads is the rows themselves rather than a table of strings -- a name spelled inline in
 * the service, which is how `Loyer studio` and `Prime annuelle` reached an English
 * reader, is caught as surely as one in the ledger.
 *
 * The category tree is left out on purpose: `default-taxonomy.ts` owns those names in
 * both languages and `default-taxonomy.test.ts` is where they are held level.
 */
describe('the language the demonstration is seeded in', () => {
  const words = (row: Row): string[] =>
    [
      row.name,
      row.label,
      row.institution,
      (row.details as { description?: string } | undefined)?.description,
    ].filter((word): word is string => typeof word === 'string');

  it('names every row it writes in that language, and repeats itself only where it means to', async () => {
    const fr = await seed('fr');
    const en = await seed('en');
    const repeated: string[] = [];

    for (const model of ['asset', 'account', 'transaction', 'goal']) {
      const left = fr[model]!;
      const right = en[model]!;
      expect(right.length).toBe(left.length);
      left.forEach((row, i) => {
        const here = words(row);
        const there = words(right[i]!);
        expect(there.length).toBe(here.length);
        here.forEach((word, w) => {
          if (word === there[w]) repeated.push(`${model}: ${word}`);
        });
      });
    }

    expect([...new Set(repeated)].sort()).toEqual(SAME_IN_BOTH);
  });

  /**
   * The language is the one thing this service cannot be built without, and until
   * 2026-10-16 nothing said so: a stub answering `false` to every key built fine and
   * failed 300 lines later, inside a Prisma write, in the one CI job that owns a
   * database. The test above cannot see it either, since a name that is not a string
   * drops out of both halves and the two halves still match.
   */
  it('refuses to be built on a configuration naming no language', () => {
    for (const answer of [undefined, false, 'de']) {
      expect(
        () =>
          new DemoSeedService(
            {} as unknown as Db,
            { get: () => answer } as unknown as ConfigService<AppConfig, true>,
          ),
      ).toThrow(/DEMO_SEED_LOCALE/);
    }
  });
});
