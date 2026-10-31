// `pg` as the Prisma adapter sees it, backed by the worker's PGlite instead of a socket.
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

// Every value travels as Postgres text both ways; pg's own parsers turn it into JS, as on a real server.
const raw = (table) => Object.fromEntries(Object.keys(table).map((k) => [k, (v) => v]));
const PARSERS = raw(pgliteTypes.parsers);
const SERIALIZERS = raw(pgliteTypes.serializers);

async function run(cfg, values) {
  const db = await globalThis.__pgliteReady;
  if (typeof cfg === 'string') cfg = { text: cfg, values };
  const params = (cfg.values ?? []).map((v) => prepareValue(v));
  const res = await db.query(cfg.text, params, {
    rowMode: 'array',
    parsers: PARSERS,
    serializers: SERIALIZERS,
  });
  const parse = cfg.types?.getTypeParser;
  const fields = res.fields.map((f) => ({ name: f.name, dataTypeID: f.dataTypeID }));
  const rows = parse
    ? res.rows.map((row) =>
        row.map((v, i) =>
          // PGlite has no raw entry for array types and already returns text[] as an array,
          // which pg-types would read as a malformed string and turn into [].
          v === null || typeof v !== 'string' ? v : parse(fields[i].dataTypeID, 'text')(v),
        ),
      )
    : res.rows;
  return { fields, rows, rowCount: res.affectedRows ?? rows.length, command: '' };
}

class Pool extends EventEmitter {
  constructor(options) {
    super();
    this.options = options ?? {};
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
    const release = await lock();
    const client = new EventEmitter();
    client.query = run;
    client.release = () => release();
    return client;
  }
  async end() {}
}

module.exports = { Pool, types, default: { Pool, types } };
