import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DemoSeedService } from './demo-seed.service';
import type { PrismaService } from '../prisma/prisma.service';
import type { ConfigService } from '@nestjs/config';
import type { SettingsService } from '../settings/settings.service';
import type { AppConfig } from '../config/configuration';

/**
 * What the `Trade.source` column really carries.
 *
 * The schema comment named `pp|boursedirect|manual` from the day the model arrived, and
 * no code outside a test fixture has ever written any of the three. The seeding below is
 * the only thing in the product that fills the column, and it writes `demo`, so a reader
 * who trusted the enumeration would have branched on values the database never holds and
 * would have missed the only one it does. The first case pins what is written, the second
 * pins the other half of the corrected comment: that nothing reads it.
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
    manualBalance: { create: create('manualBalance') },
    trade: { createMany: createMany('trade') },
    transaction: { createMany: createMany('transaction') },
    netWorthSnapshot: { createMany: createMany('netWorthSnapshot') },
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
    // The three names the schema comment used to give. None of them is ever written.
    for (const stale of ['pp', 'boursedirect', 'manual']) {
      expect(rows.trade!.some((t) => t.source === stale)).toBe(false);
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
    // Not an empty guard: five readers, four of them naming their columns.
    expect(reads.length).toBeGreaterThanOrEqual(5);
    // A groupBy names its columns in `by` and its aggregates rather than in a `select`,
    // so it is narrowed too, and this one asks for the asset and the earliest date.
    const grouped = reads.filter((r) => r.body.includes('prisma.trade.groupBy'));
    expect(grouped.map((r) => r.file)).toEqual(['positions/positions.service.ts']);
    for (const g of grouped) expect(g.body).not.toMatch(/\bsource\b/);
    // Whole rows are read in one place only, the restore, which counts the lots the
    // account already holds and carries the column back in without ever looking at it.
    const wide = reads
      .filter((r) => !grouped.includes(r) && !r.body.includes('select:'))
      .map((r) => r.file);
    expect([...new Set(wide)]).toEqual(['data-io/data-io.service.ts']);
    // And no query that names its columns asks for this one.
    for (const read of reads) expect(read.body).not.toMatch(/\bsource:\s*true\b/);
  });
});
