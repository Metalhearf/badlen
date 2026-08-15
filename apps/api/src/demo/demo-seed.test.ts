import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DemoSeedService } from './demo-seed.service';
import type { PrismaService } from '../prisma/prisma.service';
import type { ConfigService } from '@nestjs/config';
import type { SettingsService } from '../settings/settings.service';
import type { AppConfig } from '../config/configuration';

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
 * The parser id never existed, and the seeding leaves the column out of its `createMany`
 * altogether, so every operation of the demonstration portfolio, the largest set of rows
 * the product ever writes into that table, carries null: the shape the enumeration did not
 * mention at all.
 */

const API_SRC = join(__dirname, '..');

/** Every non-test source of the API, the generated Prisma client excluded. */
function sources(root: string): string[] {
  const out: string[] = [];
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name !== 'generated' && entry.name !== 'node_modules') walk(full);
      } else if (entry.name.endsWith('.ts') && !entry.name.includes('.test.')) {
        out.push(full);
      }
    }
  };
  walk(root);
  return out.sort();
}

interface Row {
  [key: string]: unknown;
}

/**
 * Enough of Prisma for `seedData` to run: the writes are recorded, and the two reads the
 * seeding makes (the categories it just created) are served from what was recorded.
 */
function recordingPrisma() {
  const rows: Record<string, Row[]> = {
    category: [],
    asset: [],
    priceHistory: [],
    account: [],
    holding: [],
    manualBalance: [],
    trade: [],
    transaction: [],
    netWorthSnapshot: [],
    goal: [],
  };
  let n = 0;
  const create =
    (model: string) =>
    ({ data }: { data: Row }) => {
      const row = { id: `${model}-${n++}`, ...data };
      rows[model]!.push(row);
      return Promise.resolve(row);
    };
  const createMany =
    (model: string) =>
    ({ data }: { data: Row[] }) => {
      for (const d of data) rows[model]!.push({ id: `${model}-${n++}`, ...d });
      return Promise.resolve({ count: data.length });
    };
  const prisma = {
    category: {
      createMany: createMany('category'),
      findMany: () => Promise.resolve(rows.category),
    },
    asset: { create: create('asset') },
    priceHistory: { createMany: createMany('priceHistory') },
    account: { create: create('account') },
    holding: { create: create('holding') },
    manualBalance: {
      create: create('manualBalance'),
      createMany: createMany('manualBalance'),
    },
    trade: { createMany: createMany('trade') },
    transaction: { createMany: createMany('transaction') },
    netWorthSnapshot: { createMany: createMany('netWorthSnapshot') },
    goal: { createMany: createMany('goal') },
  } as unknown as PrismaService;
  return { prisma, rows };
}

async function seed() {
  const { prisma, rows } = recordingPrisma();
  const service = new DemoSeedService(
    prisma,
    { get: () => undefined } as unknown as ConfigService<AppConfig, true>,
    {} as unknown as SettingsService,
  );
  await (service as unknown as { seedData: (id: string) => Promise<void> }).seedData('demo-user');
  return rows;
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

  it('is read by nobody: every query but the export narrows past it', () => {
    // Each `prisma.trade.<read verb>({ ... })` in the API, with its argument object taken
    // by balancing braces from the opening one, so a nested `select` is kept whole.
    const reads: Array<{ file: string; body: string }> = [];
    for (const file of sources(API_SRC)) {
      const text = readFileSync(file, 'utf8');
      const re = /prisma\.trade\.(findMany|findFirst|findUnique|groupBy|aggregate|count)\(\{/g;
      let m: RegExpExecArray | null;
      while ((m = re.exec(text))) {
        let depth = 1;
        let i = m.index + m[0].length;
        for (; i < text.length && depth > 0; i++) {
          if (text[i] === '{') depth++;
          else if (text[i] === '}') depth--;
        }
        reads.push({ file: file.slice(API_SRC.length + 1), body: text.slice(m.index, i) });
      }
    }
    // Not an empty guard: several readers, all but one naming their columns.
    expect(reads.length).toBeGreaterThanOrEqual(5);
    // No aggregate on this table any more. The positions page used to group it to find the
    // earliest buy per asset; it reads the lots themselves now, because it needs the
    // quantity at each drawn day and not only the day the line began, and the group was
    // keyed on the asset, which credited two lines of one security with each other's lots.
    expect(reads.filter((r) => r.body.includes('prisma.trade.groupBy'))).toEqual([]);
    // A `count` brings back no column at all, so it is narrow by construction rather than
    // by naming its columns: the financial erasure counts the lots it is about to take, and
    // the movement list counts them to say how much of a perimeter's past it left out.
    // Neither could read this one if it wanted to.
    const counted = reads.filter((r) => r.body.includes('prisma.trade.count'));
    expect(counted.map((r) => r.file)).toEqual([
      'data-io/wipe.service.ts',
      'movements/movements.service.ts',
    ]);
    // Whole rows are read in one place only, the restore, which counts the lots the
    // account already holds and carries the column back in without ever looking at it.
    const wide = reads
      .filter((r) => !counted.includes(r) && !r.body.includes('select:'))
      .map((r) => r.file);
    expect([...new Set(wide)]).toEqual(['data-io/data-io.service.ts']);
    // And no query that names its columns asks for this one.
    for (const read of reads) expect(read.body).not.toMatch(/\bsource:\s*true\b/);
  });
});

/**
 * Which accounts of the sample portfolio really carry dated lots. AnalyticsService used to
 * explain the crypto side's absence from its return math by "they have no Trade lots", and
 * this is the counter-example: the coins are the second-best covered accounts of the only
 * portfolio the product ever lays lots into. Their absence is a matter of which breakdown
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

describe('Transaction.source, what the application writes into it', () => {
  it('leaves every operation of the demonstration portfolio without a provenance', async () => {
    const rows = await seed();
    // Not an empty guard: eighteen months of a checking account, laid down in one call.
    expect(rows.transaction!.length).toBeGreaterThan(150);
    // The column is not set to null, it is absent from the payload, which is the reason
    // the enumeration never had a chance to name the value the rows end up carrying.
    expect(rows.transaction!.every((t) => !('source' in t))).toBe(true);
    // In particular not the two labels the enumeration did give, and not the one the
    // same seeding writes onto the lots twenty lines higher.
    for (const label of ['import', 'manual', 'demo']) {
      expect(rows.transaction!.some((t) => t.source === label)).toBe(false);
    }
  });

  it('is written from four places, and only two of them name a label', () => {
    const writes = /prisma\.transaction\.(create|createMany|update|updateMany|upsert)\(/;
    // A quoted literal handed to a `source` key, comments stripped first so the corrected
    // schema comment and the prose of a service cannot be counted as code.
    const literals = (code: string) =>
      [...code.matchAll(/\bsource:\s*'([^']*)'/g)].map((m) => m[1]);
    const stripComments = (text: string) =>
      text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^[ \t]*\/\/.*$/gm, '');

    const byFile = new Map<string, string[]>();
    for (const file of sources(API_SRC)) {
      const code = stripComments(readFileSync(file, 'utf8'));
      if (writes.test(code)) byFile.set(file.slice(API_SRC.length + 1), literals(code));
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
    // And no writer anywhere hands the column a parser or mapping-profile id: the
    // mapping profiles it would have named were dropped on 15 August 2026, for never
    // having been written.
    expect([...byFile.values()].flat().sort()).toEqual(['demo', 'import', 'manual']);
  });
});
