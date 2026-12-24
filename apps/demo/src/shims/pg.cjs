// `pg` as Prisma 8's driver sees it, backed by the worker's PGlite instead of a socket.
// One "connection" at a time, held from connect() to release(), so a transaction never
// interleaves with another query.
const { EventEmitter } = require('node:events');
const types = require('pg-types');
const { prepareValue } = require('pg/lib/utils');
const { types: pgliteTypes } = require('@electric-sql/pglite');

let tail = Promise.resolve();
function lock() {
  let release;
  const held = new Promise((r) => (release = r));
  const acquired = tail.then(() => release);
  tail = tail.then(() => held);
  return acquired;
}

// Every value travels as Postgres text both ways, and the parsers the driver hands over turn
// it into JS, as on a real server. Every type, arrays included: Prisma decodes a list from its
// text and refuses the array PGlite would make of it.
const PARSERS = new Proxy({}, { get: () => (v) => v });
const SERIALIZERS = Object.fromEntries(
  Object.keys(pgliteTypes.serializers).map((k) => [k, (v) => v]),
);

async function run(cfg, values) {
  const db = await globalThis.__pgliteReady;
  if (typeof cfg === 'string') cfg = { text: cfg, values };
  const params = (cfg.values ?? []).map((v) => prepareValue(v));
  const res = await db.query(cfg.text, params, {
    rowMode: 'array',
    parsers: PARSERS,
    serializers: SERIALIZERS,
  });
  const parse = cfg.types?.getTypeParser ?? types.getTypeParser;
  const fields = res.fields.map((f) => ({ name: f.name, dataTypeID: f.dataTypeID }));
  const decoded = res.rows.map((row) =>
    row.map((v, i) => (v === null ? null : parse(fields[i].dataTypeID, 'text')(v))),
  );
  const rows =
    cfg.rowMode === 'array'
      ? decoded
      : decoded.map((r) => Object.fromEntries(fields.map((f, i) => [f.name, r[i]])));
  return { fields, rows, rowCount: res.affectedRows ?? rows.length, command: '' };
}

// The driver extends it for the pools it makes itself, which this Pool never constructs.
class Client extends EventEmitter {}

// The driver tells a pool by its three counters.
class Pool extends EventEmitter {
  constructor(options) {
    super();
    this.options = options ?? {};
    this.totalCount = 0;
    this.idleCount = 0;
    this.waitingCount = 0;
    // Handed out again on each connect(), as an idle pg connection is: the driver sets up a
    // connection it has not seen before, and once is enough.
    this.client = Object.assign(new EventEmitter(), { query: run, release: () => {} });
  }
  async query(cfg, values) {
    const release = await lock();
    try {
      return await run(cfg, values);
    } finally {
      release();
    }
  }
  async connect() {
    this.client.release = await lock();
    return this.client;
  }
  async end() {}
}

module.exports = { Client, Pool, types, default: { Client, Pool, types } };
