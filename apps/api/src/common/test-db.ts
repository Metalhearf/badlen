/**
 * A real PostgreSQL for the unit suites, in process: PGlite, migrated by the same SQL the
 * image applies, behind the same Prisma 8 client the API runs. A double of the client
 * would have to re-implement every filter, relation, default and constraint it answers
 * for, and each one it got wrong would be a test proving the double.
 *
 * The run migrates one database (vitest.global-setup.ts), each vitest worker opens a copy
 * of it once, and every test empties it (`emptyDatabase`). Sharing is safe because the
 * suite runs without isolation (vitest.config.mts): one module registry per worker, whose
 * files run one after another.
 *
 * Referential actions, unique constraints and column types are PostgreSQL's own here.
 * What PGlite cannot stand for is a second connection: it has one, so a transaction holds
 * it whole and a query sent outside the transaction waits for it to end. Concurrency is
 * proved in the live suites, against a server.
 */
import { EventEmitter } from 'node:events';
import { readFile } from 'node:fs/promises';
import { PGlite, types as pgliteTypes, type SerializerOptions } from '@electric-sql/pglite';
import postgres from '@prisma/orm-postgres/runtime';
import { types as pgTypes } from 'pg';
import { inject } from 'vitest';
import { contract, type Db } from '../prisma/db';

declare module 'vitest' {
  export interface ProvidedContext {
    /** The migrated data directory vitest.global-setup.ts wrote for this run. */
    migratedDatabase: string;
  }
}

type Row = Record<string, unknown>;
type TypeParser = (oid: number, format: 'text') => (value: string) => unknown;
type PgQuery = {
  text: string;
  values?: unknown[];
  rowMode?: 'array';
  types?: { getTypeParser: TypeParser };
};

/** The models of the contract, by the name Prisma 8 gives them (`db.orm.public.<Model>`). */
export type ModelName = keyof typeof contract.storage.namespaces.public.entries.table;

/**
 * PGlite parses what it reads and Prisma 8 decodes what it reads, and the second refuses
 * the first's work (a `Date` where it expects a timestamp's text, an array where it
 * expects `{a,b}`). So PGlite is told to leave every value as the server's text and every
 * parameter as given, and the parsers the driver hands over are applied here, as `pg`
 * would apply them.
 */
const RAW_PARSERS = new Proxy({}, { get: () => (value: string) => value });
const RAW_SERIALIZERS = Object.fromEntries(
  Object.keys(pgliteTypes.serializers).map((oid) => [oid, (value: unknown) => value]),
) as SerializerOptions;

/** One statement at a time, and a transaction's whole span: PGlite has one connection. */
class Turn {
  private last = Promise.resolve();

  take(): Promise<() => void> {
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    const ready = this.last.then(() => release);
    this.last = this.last.then(() => held);
    return ready;
  }
}

function asPgQuery(query: string | PgQuery, values?: unknown[]): PgQuery {
  return typeof query === 'string' ? { text: query, values } : query;
}

/** A text list as PostgreSQL reads one: `{"a","b"}`, every element quoted. */
function textArray(list: unknown[]): string {
  const items = list.map((v) =>
    v === null ? 'NULL' : `"${String(v).replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`,
  );
  return `{${items.join(',')}}`;
}

/**
 * A parameter as `pg` sends one, which is what Prisma 8 hands its values to: a number or
 * a list stays a JavaScript value until the driver writes it, and PGlite, told to leave
 * parameters alone, would write it as it is.
 */
function wireParam(value: unknown): unknown {
  if (value === null || value === undefined) return null;
  if (value instanceof Uint8Array) return value;
  if (Array.isArray(value)) return textArray(value);
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value);
}

const TIMESTAMP = 1114;

/**
 * `pg`'s parsers, but a timestamp without a zone read as UTC, which is what every column
 * holds. `pg` reads one in the machine's zone, which moves a test's dates by the machine's
 * offset from UTC.
 */
const utcParser: TypeParser = (oid, format) =>
  oid === TIMESTAMP
    ? (value) => new Date(`${value.replace(' ', 'T')}Z`)
    : (pgTypes.getTypeParser as TypeParser)(oid, format);

async function run(pglite: PGlite, query: PgQuery) {
  const res = await pglite.query<unknown[]>(query.text, (query.values ?? []).map(wireParam), {
    rowMode: 'array',
    parsers: RAW_PARSERS,
    serializers: RAW_SERIALIZERS,
  });
  const parser = query.types?.getTypeParser ?? (pgTypes.getTypeParser as TypeParser);
  const fields = res.fields.map((f) => ({ name: f.name, dataTypeID: f.dataTypeID }));
  const decoded = res.rows.map((row) =>
    row.map((v, i) => (v === null ? null : parser(fields[i]!.dataTypeID, 'text')(v as string))),
  );
  const rows =
    query.rowMode === 'array'
      ? decoded
      : decoded.map((r) => Object.fromEntries(fields.map((f, i) => [f.name, r[i]])));
  return { fields, rows, rowCount: res.affectedRows ?? rows.length, command: '' };
}

/**
 * The part of `pg.Pool` Prisma 8 uses, over one PGlite. Prisma recognises a pool by its
 * three counters, so they are here even though nothing reads them.
 */
class PglitePool extends EventEmitter {
  readonly totalCount = 0;
  readonly idleCount = 0;
  readonly waitingCount = 0;
  /** The text of every statement the client sent, in order. */
  readonly sent: string[] = [];
  private readonly turn = new Turn();

  constructor(private readonly pglite: PGlite) {
    super();
  }

  query(query: string | PgQuery, values?: unknown[]) {
    return this.alone(() => this.send(asPgQuery(query, values)));
  }

  /**
   * The one connection, handed out again each time as `pg.Pool` hands out an idle one: the
   * driver configures a connection it has not seen (`set_config`) and only once.
   */
  private readonly client = Object.assign(new EventEmitter(), {
    query: (query: string | PgQuery, values?: unknown[]) => this.send(asPgQuery(query, values)),
    release: () => undefined as void,
  });

  async connect() {
    this.client.release = await this.turn.take();
    return this.client;
  }

  /** A statement of the test's own, which waits its turn and is not counted as sent. */
  unseen(text: string, values: unknown[]) {
    return this.alone(() =>
      run(this.pglite, { text, values, types: { getTypeParser: utcParser } }),
    );
  }

  private async alone<T>(work: () => Promise<T>): Promise<T> {
    const release = await this.turn.take();
    try {
      return await work();
    } finally {
      release();
    }
  }

  private send(query: PgQuery) {
    this.sent.push(query.text);
    return run(this.pglite, query);
  }

  async end(): Promise<void> {}
}

type Column = { codecId: string; nullable: boolean; default?: unknown; many?: unknown };
type Table = { columns: Record<string, Column> };

const TABLES = contract.storage.namespaces.public.entries.table as unknown as Record<
  ModelName,
  Table
>;

/** Columns Prisma fills on create, with no default in the database to fall back on. */
const GENERATED = new Map<string, string>(
  contract.execution.mutations.defaults.flatMap((d) =>
    d.onCreate ? [[`${d.ref.entry}.${d.ref.field}`, d.onCreate.id] as [string, string]] : [],
  ),
);

function wireValue(column: Column, value: unknown): unknown {
  if (value === null || value === undefined) return null;
  if (column.codecId === 'pg/jsonb@1') return JSON.stringify(value);
  return wireParam(value);
}

export interface TestDatabase {
  /** The client the services take, as `PrismaModule` gives it to them. */
  readonly db: Db;
  /**
   * Rows straight into a table, past the client and its types, so a test can state only
   * the columns its case is about. Prisma's own key and timestamps are filled in where a
   * row leaves them out (`Account-1`, now); the database's defaults fill the rest, and a
   * required column with neither is the database's refusal, as it would be in production.
   */
  seed(model: ModelName, rows: Row[]): Promise<void>;
  /**
   * A statement straight to PostgreSQL, for what a test reads past the client. Values come
   * back as `pg` gives them, a numeric as its text, except that a timestamp is the UTC
   * instant the column holds.
   */
  sql<T extends Row = Row>(text: string, values?: unknown[]): Promise<T[]>;
  /**
   * The reads and writes the client sent since the database was emptied, in order: not the
   * driver's own statements (`DRIVER_OWN`), nor what `seed` and `sql` send.
   */
  statements(): readonly string[];
}

/**
 * What the driver sends of its own accord: an empty statement checking a connection it takes
 * from the pool, the date style it sets on a new one, and the transaction's own bounds.
 */
const DRIVER_OWN =
  /^(|SELECT set_config\(.*|BEGIN.*|COMMIT|ROLLBACK.*|SAVEPOINT .*|RELEASE SAVEPOINT .*)$/;

/** Its methods are bound, so a test may take them apart: `const { db, seed } = ...`. */
class Harness implements TestDatabase {
  readonly db: Db;
  private readonly pool: PglitePool;
  private seq = 0;

  constructor(private readonly pglite: PGlite) {
    this.pool = new PglitePool(pglite);
    this.db = postgres({ contract, pg: this.pool as never, verifyContractSignature: false });
  }

  async empty(): Promise<void> {
    const tables = Object.keys(TABLES)
      .map((t) => `"${t}"`)
      .join(', ');
    await this.pglite.exec(`TRUNCATE ${tables} RESTART IDENTITY CASCADE`);
    this.pool.sent.length = 0;
    this.seq = 0;
  }

  seed = async (model: ModelName, rows: Row[]): Promise<void> => {
    const table = TABLES[model];
    if (!table) throw new Error(`No table for the model ${model}`);
    for (const given of rows) {
      const row: Row = { ...given };
      for (const [name, column] of Object.entries(table.columns)) {
        if (row[name] !== undefined || column.nullable || column.default) continue;
        const generator = GENERATED.get(`${model}.${name}`);
        if (generator === 'timestampNow') row[name] = new Date();
        else if (generator) row[name] = `${model}-${++this.seq}`;
      }
      const names = Object.keys(row).filter((name) => row[name] !== undefined);
      const unknown = names.filter((name) => !table.columns[name]);
      if (unknown.length) throw new Error(`${model} has no column ${unknown.join(', ')}`);
      await this.pool.unseen(
        `INSERT INTO "${model}" (${names.map((n) => `"${n}"`).join(', ')}) VALUES (${names
          .map((_, i) => `$${i + 1}`)
          .join(', ')})`,
        names.map((name) => wireValue(table.columns[name]!, row[name])),
      );
    }
  };

  sql = async <T extends Row = Row>(text: string, values: unknown[] = []): Promise<T[]> =>
    (await this.pool.unseen(text, values)).rows as T[];

  statements = (): readonly string[] => this.pool.sent.filter((text) => !DRIVER_OWN.test(text));
}

/**
 * The clock as it was when this module loaded, before any suite faked it: imports run
 * before a test does.
 */
const REAL_CLOCK = { Date, setTimeout, clearTimeout };

/**
 * PostgreSQL arms its timeouts (the idle flush of its statistics among them) with
 * `setTimeout` and checks them against `Date`, and a suite that fakes time replaces both.
 * A timeout armed on one clock and checked on the other is never due and always re-armed:
 * it prints a `TimeoutOverflowWarning` a millisecond, and a fake-timer advance that meets
 * it never ends. So PGlite starts, runs every statement and fires every timer it arms on
 * the real clock. A statement runs synchronously, so no test code sees the real clock;
 * the start does not, but the suite is awaiting it, so only a timer the suite armed
 * before could.
 *
 * Returns what puts the suite's own clock back.
 */
function useRealClock(): () => void {
  const faked = {
    Date: globalThis.Date,
    setTimeout: globalThis.setTimeout,
    clearTimeout: globalThis.clearTimeout,
  };
  Object.assign(globalThis, {
    Date: REAL_CLOCK.Date,
    setTimeout: (callback: (...args: unknown[]) => void, ms?: number, ...args: unknown[]) =>
      REAL_CLOCK.setTimeout(() => onRealClock(() => callback(...args)), ms),
    clearTimeout: REAL_CLOCK.clearTimeout,
  });
  return () => Object.assign(globalThis, faked);
}

function onRealClock<T>(work: () => T): T {
  const restore = useRealClock();
  try {
    return work();
  } finally {
    restore();
  }
}

/**
 * A PostgreSQL holding the migrated schema, started and run on the real clock. A worker
 * starts one, on the first `emptyDatabase()` of whichever file it runs first.
 */
export async function startDatabase(): Promise<PGlite> {
  const migrated = new Blob([await readFile(inject('migratedDatabase'))]);
  const restore = useRealClock();
  let pglite: PGlite;
  try {
    pglite = await PGlite.create({ loadDataDir: migrated });
  } finally {
    restore();
  }
  const statement = pglite.execProtocolRawSync.bind(pglite);
  pglite.execProtocolRawSync = (message) => onRealClock(() => statement(message));
  return pglite;
}

let opening: Promise<Harness> | undefined;

/** This worker's database, with every table emptied. */
export async function emptyDatabase(): Promise<TestDatabase> {
  opening ??= startDatabase().then((pglite) => new Harness(pglite));
  const harness = await opening;
  await harness.empty();
  return harness;
}
