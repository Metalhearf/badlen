/**
 * An in-memory PrismaService that *applies* each `where`, to prove a service refuses another
 * reader's row: a `vi.fn()` double answers the same row whether `userId` was filtered or not.
 *
 * Supported in `where`: scalar equality (null included), `in`, `not`, `lt/lte/gt/gte`,
 * `contains` (with `mode: 'insensitive'`), `startsWith`, a Json `equals`, whole or at a `path`,
 * `AND`/`OR`/`NOT`, `is`, and a nested relation such as `{ account: { userId } }`.
 *
 * Referential actions (`Cascade`, `Restrict`, `SetNull`) are PostgreSQL's and absent here; they
 * are proved in tenant-isolation.live.test.ts, and a test on this double must not claim them.
 */

import { isDeepStrictEqual } from 'node:util';
import { fakePriceReads } from './fake-prices';

type Row = Record<string, any>;

/** Which scalar column carries the foreign key for each relation a `where` may traverse. */
const RELATIONS: Record<string, Record<string, { model: string; from: string }>> = {
  account: { user: { model: 'user', from: 'userId' } },
  holding: {
    account: { model: 'account', from: 'accountId' },
    asset: { model: 'asset', from: 'assetId' },
  },
  transaction: {
    account: { model: 'account', from: 'accountId' },
    category: { model: 'category', from: 'categoryId' },
  },
  priceHistory: { asset: { model: 'asset', from: 'assetId' } },
  category: { parent: { model: 'category', from: 'parentId' } },
  categoryRule: { category: { model: 'category', from: 'categoryId' } },
  manualBalance: { account: { model: 'account', from: 'accountId' } },
  deletedTransaction: { account: { model: 'account', from: 'accountId' } },
  apiKey: { user: { model: 'user', from: 'userId' } },
  refreshToken: { user: { model: 'user', from: 'userId' } },
  credential: { user: { model: 'user', from: 'userId' } },
  asset: { user: { model: 'user', from: 'userId' } },
  trade: {
    user: { model: 'user', from: 'userId' },
    asset: { model: 'asset', from: 'assetId' },
    account: { model: 'account', from: 'accountId' },
  },
  netWorthSnapshot: { user: { model: 'user', from: 'userId' } },
  courseProgress: { user: { model: 'user', from: 'userId' } },
  userAchievement: { user: { model: 'user', from: 'userId' } },
  goal: { user: { model: 'user', from: 'userId' } },
  handOver: { user: { model: 'user', from: 'userId' } },
  relay: { user: { model: 'user', from: 'userId' } },
  relayEvent: { user: { model: 'user', from: 'userId' } },
  lifeEvent: {
    user: { model: 'user', from: 'userId' },
    account: { model: 'account', from: 'accountId' },
  },
};

/** The other side of the same relations: the rows of a child table pointing back at this one. */
const CHILDREN: Record<string, Record<string, { model: string; from: string }>> = {
  account: {
    holdings: { model: 'holding', from: 'accountId' },
    manualBalances: { model: 'manualBalance', from: 'accountId' },
    transactions: { model: 'transaction', from: 'accountId' },
    trades: { model: 'trade', from: 'accountId' },
    deletedTransactions: { model: 'deletedTransaction', from: 'accountId' },
  },
  asset: { holdings: { model: 'holding', from: 'assetId' } },
};

/** Models the double knows about. A table is created empty on first use. */
const MODELS = [
  'user',
  'account',
  'asset',
  'holding',
  'transaction',
  'trade',
  'category',
  'categoryRule',
  'manualBalance',
  'priceHistory',
  'deletedTransaction',
  'apiKey',
  'refreshToken',
  'credential',
  'netWorthSnapshot',
  'courseProgress',
  'userAchievement',
  'goal',
  'lifeEvent',
  'handOver',
  'relay',
  'relayEvent',
  'appSetting',
] as const;

type ModelName = (typeof MODELS)[number];

function sameValue(a: unknown, b: unknown): boolean {
  if (a instanceof Date && b instanceof Date) return a.getTime() === b.getTime();
  if (a instanceof Date && typeof b === 'string') return a.toISOString() === b;
  // A column a `create` left out is NULL in the database.
  if (b === null) return a === null || a === undefined;
  return a === b;
}

/** Where a query names its relations: Prisma resolves one in a `select` as in an `include`. */
function asRelations(args: Row): Row | undefined {
  return (args.include ?? args.select) as Row | undefined;
}

/** A seeded decimal string, compared as a number: as text, `'9.00'` sorts above `'150.00'`. */
const NUMERIC = /^-?\d+(\.\d+)?$/;

function compare(a: unknown, b: unknown): number {
  const scalar = (v: unknown) =>
    v instanceof Date ? v.getTime() : typeof v === 'string' && NUMERIC.test(v) ? Number(v) : v;
  const av = scalar(a);
  const bv = scalar(b);
  if (typeof av === 'number' && typeof bv === 'number') return av - bv;
  return String(av) < String(bv) ? -1 : String(av) > String(bv) ? 1 : 0;
}

export class FakePrisma {
  private readonly tables = new Map<string, Row[]>();
  private seq = 0;

  /** Rows currently stored for a model, so a test can assert nothing was written. */
  rows(model: ModelName): Row[] {
    return this.table(model).map((r) => ({ ...r }));
  }

  /** Seed rows straight into a table, bypassing every default. */
  seed(model: ModelName, rows: Row[]): void {
    this.table(model).push(...rows.map((r) => ({ id: r.id ?? this.nextId(model), ...r })));
  }

  private table(model: string): Row[] {
    let t = this.tables.get(model);
    if (!t) {
      t = [];
      this.tables.set(model, t);
    }
    return t;
  }

  private nextId(model: string): string {
    return `${model}-${++this.seq}`;
  }

  private matches(model: string, row: Row, where: unknown): boolean {
    if (!where || typeof where !== 'object') return true;
    for (const [key, cond] of Object.entries(where as Row)) {
      if (cond === undefined) continue;

      if (key === 'AND') {
        const list = Array.isArray(cond) ? cond : [cond];
        if (!list.every((c) => this.matches(model, row, c))) return false;
        continue;
      }
      if (key === 'OR') {
        const list = Array.isArray(cond) ? cond : [cond];
        if (!list.some((c) => this.matches(model, row, c))) return false;
        continue;
      }
      if (key === 'NOT') {
        if (this.matches(model, row, cond)) return false;
        continue;
      }
      // `{ category: { is: {...} } }` on a nullable relation, already walked: `is` only wraps.
      if (key === 'is') {
        if (!this.matches(model, row, cond)) return false;
        continue;
      }

      const relation = RELATIONS[model]?.[key];
      if (relation && cond !== null && typeof cond === 'object' && !(cond instanceof Date)) {
        const fk = row[relation.from];
        const parent = fk == null ? undefined : this.table(relation.model).find((r) => r.id === fk);
        if (!parent) return false;
        if (!this.matches(relation.model, parent, cond)) return false;
        continue;
      }

      const value = row[key];
      if (cond !== null && typeof cond === 'object' && !(cond instanceof Date)) {
        const c = cond as Row;
        if ('in' in c && !(c.in as unknown[]).some((v) => sameValue(value, v))) return false;
        if ('notIn' in c && (c.notIn as unknown[]).some((v) => sameValue(value, v))) return false;
        // `hasSome`: the mirror of `in`, the column being the list.
        if ('hasSome' in c) {
          const held = Array.isArray(value) ? value : [];
          if (!(c.hasSome as unknown[]).some((v) => held.some((h) => sameValue(h, v))))
            return false;
        }
        if ('not' in c && sameValue(value, c.not)) return false;
        // A Json column read at a path, `{ path: ['sessionId'], equals: x }`.
        if ('path' in c) {
          const at = (c.path as string[]).reduce<any>((v, k) => v?.[k], value);
          if (!sameValue(at, c.equals)) return false;
        } else if ('equals' in c && !isDeepStrictEqual(value, c.equals)) return false;
        if ('startsWith' in c && !(typeof value === 'string' && value.startsWith(c.startsWith)))
          return false;
        if ('lt' in c && !(compare(value, c.lt) < 0)) return false;
        if ('lte' in c && !(compare(value, c.lte) <= 0)) return false;
        if ('gt' in c && !(compare(value, c.gt) > 0)) return false;
        if ('gte' in c && !(compare(value, c.gte) >= 0)) return false;
        // `insensitive` is PostgreSQL's ILIKE: case folded, accents kept. A null column contains nothing.
        if ('contains' in c) {
          if (typeof value !== 'string') return false;
          const fold = (s: string) => (c.mode === 'insensitive' ? s.toLowerCase() : s);
          if (!fold(value).includes(fold(String(c.contains)))) return false;
        }
        continue;
      }

      if (!sameValue(value, cond)) return false;
    }
    return true;
  }

  /**
   * A compound unique such as `{ accountId_date: { accountId, date } }` is flattened
   * into the plain equality filter it stands for; anything else is already one.
   */
  private flatten(where: Row | undefined): Row {
    if (!where) return {};
    const out: Row = {};
    for (const [key, value] of Object.entries(where)) {
      if (key.includes('_') && value !== null && typeof value === 'object') {
        Object.assign(out, value);
      } else {
        out[key] = value;
      }
    }
    return out;
  }

  /** Attach related rows named by an `include` or a `select`, whole: a superset is enough here. */
  private hydrate(model: string, row: Row, include: Row | undefined): Row {
    if (!include) return { ...row };
    const out: Row = { ...row };
    for (const [key, want] of Object.entries(include)) {
      if (!want) continue;
      const relation = RELATIONS[model]?.[key];
      if (relation) {
        const fk = row[relation.from];
        out[key] =
          fk == null ? null : (this.table(relation.model).find((r) => r.id === fk) ?? null);
        continue;
      }
      // A list of children, with its nested `where`, `orderBy`, `take` and include honoured.
      const children = CHILDREN[model]?.[key];
      if (!children) continue;
      const spec = (typeof want === 'object' ? want : {}) as Row;
      let rows = this.table(children.model).filter((r) => r[children.from] === row.id);
      if (spec.where) rows = rows.filter((r) => this.matches(children.model, r, spec.where));
      rows = this.sort(rows, spec.orderBy);
      if (spec.take) rows = rows.slice(0, spec.take as number);
      out[key] = rows.map((r) => this.hydrate(children.model, r, asRelations(spec)));
    }
    return out;
  }

  private sort(rows: Row[], orderBy: unknown): Row[] {
    if (!orderBy) return rows;
    const clauses = (Array.isArray(orderBy) ? orderBy : [orderBy]) as Row[];
    return [...rows].sort((a, b) => {
      for (const clause of clauses) {
        for (const [field, dir] of Object.entries(clause)) {
          const c = compare(a[field], b[field]);
          if (c !== 0) return dir === 'desc' ? -c : c;
        }
      }
      return 0;
    });
  }

  private delegate(model: string) {
    const find = (args: Row = {}) => {
      const rows = this.table(model).filter((r) => this.matches(model, r, args.where));
      return this.sort(rows, args.orderBy);
    };
    return {
      findFirst: async (args: Row = {}) => {
        const row = find(args)[0];
        return row ? this.hydrate(model, row, asRelations(args)) : null;
      },
      findUnique: async (args: Row = {}) => {
        const row = this.table(model).find((r) => this.matches(model, r, this.flatten(args.where)));
        return row ? this.hydrate(model, row, asRelations(args)) : null;
      },
      /** Prisma throws P2025 when nothing matches; the message is what a log would show. */
      findUniqueOrThrow: async (args: Row = {}) => {
        const row = this.table(model).find((r) => this.matches(model, r, this.flatten(args.where)));
        if (!row) throw new Error(`fake-prisma: no ${model} matches the unique filter`);
        return this.hydrate(model, row, asRelations(args));
      },
      findMany: async (args: Row = {}) => {
        const rows = find(args).slice(args.skip ?? 0);
        const taken = args.take ? rows.slice(0, args.take) : rows;
        return taken.map((r) => this.hydrate(model, r, asRelations(args)));
      },
      count: async (args: Row = {}) => find(args).length,
      /**
       * Only the shapes this codebase asks for: `by` on scalars, `_min`, `_max`,
       * `_sum` and `_count`. The last one counts rows rather than values, so it is
       * built apart from the three that reduce a field: `_all` is the whole group,
       * a named field is how many rows carry a value for it.
       */
      groupBy: async (args: Row) => {
        const by = args.by as string[];
        const groups = new Map<string, Row[]>();
        for (const row of find(args)) {
          const key = JSON.stringify(by.map((f) => row[f] ?? null));
          groups.set(key, [...(groups.get(key) ?? []), row]);
        }
        return [...groups.values()].map((rows) => {
          const out: Row = {};
          for (const field of by) out[field] = rows[0][field] ?? null;
          for (const agg of ['_min', '_max', '_sum'] as const) {
            const spec = args[agg] as Row | undefined;
            if (!spec) continue;
            out[agg] = Object.fromEntries(
              Object.keys(spec).map((field) => {
                const values = rows.map((r) => r[field]).filter((v) => v != null);
                if (!values.length) return [field, null];
                const sorted = [...values].sort((a, b) => compare(a, b));
                if (agg === '_min') return [field, sorted[0]];
                if (agg === '_max') return [field, sorted[sorted.length - 1]];
                return [field, values.reduce((a, b) => Number(a) + Number(b), 0)];
              }),
            );
          }
          const counted = args._count as Row | undefined;
          if (counted) {
            out._count = Object.fromEntries(
              Object.keys(counted).map((field) => [
                field,
                field === '_all' ? rows.length : rows.filter((r) => r[field] != null).length,
              ]),
            );
          }
          return out;
        });
      },
      create: async (args: Row) => {
        const row = { id: this.nextId(model), createdAt: new Date(), ...args.data };
        this.table(model).push(row);
        return this.hydrate(model, row, asRelations(args));
      },
      createMany: async (args: Row) => {
        const data = Array.isArray(args.data) ? args.data : [args.data];
        for (const d of data) this.table(model).push({ id: this.nextId(model), ...d });
        return { count: data.length };
      },
      update: async (args: Row) => {
        const row = this.table(model).find((r) => this.matches(model, r, this.flatten(args.where)));
        // Prisma throws P2025 here; the message is what a caller would see in a log.
        if (!row) throw new Error(`fake-prisma: no ${model} matches the update filter`);
        Object.assign(row, args.data);
        return this.hydrate(model, row, asRelations(args));
      },
      updateMany: async (args: Row) => {
        const rows = find(args);
        for (const row of rows) Object.assign(row, args.data);
        return { count: rows.length };
      },
      upsert: async (args: Row) => {
        const row = this.table(model).find((r) => this.matches(model, r, this.flatten(args.where)));
        if (row) {
          Object.assign(row, args.update);
          return { ...row };
        }
        const created = { id: this.nextId(model), ...args.create };
        this.table(model).push(created);
        return { ...created };
      },
      delete: async (args: Row) => {
        const table = this.table(model);
        const index = table.findIndex((r) => this.matches(model, r, this.flatten(args.where)));
        if (index < 0) throw new Error(`fake-prisma: no ${model} matches the delete filter`);
        return table.splice(index, 1)[0];
      },
      deleteMany: async (args: Row = {}) => {
        const table = this.table(model);
        const doomed = new Set(find(args));
        const kept = table.filter((r) => !doomed.has(r));
        const count = table.length - kept.length;
        table.length = 0;
        table.push(...kept);
        return { count };
      },
    };
  }

  /**
   * The object handed to a service in place of PrismaService. Delegates are built
   * eagerly so `prisma.holding.findFirst` resolves the way the real client does, and
   * `$transaction` runs the promises it is given, which are already in flight.
   */
  client(): any {
    const client: Row = {
      // An advisory lock: one caller at a time is already the case here.
      $executeRaw: async () => 0,
      $transaction: async (ops: unknown) =>
        Array.isArray(ops) ? Promise.all(ops) : (ops as (tx: unknown) => unknown)(client),
      // The price statements, with the ownership join both carry (fake-prices.ts).
      $queryRaw: (strings: TemplateStringsArray, ...values: unknown[]) =>
        fakePriceReads(
          this.table('priceHistory'),
          (assetId) => this.table('asset').find((a) => a.id === assetId)?.userId,
        )(strings, ...values),
    };
    for (const model of MODELS) client[model] = this.delegate(model);
    return client;
  }
}
