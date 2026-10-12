import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { INVENTORY } from './backup-inventory';

/**
 * What a backup carries, column by column, held against the schema.
 *
 * The point of this file is the failure it produces, not the assertions it passes.
 * Adding a column to schema.prisma makes it red until someone writes the column down
 * in `backup-inventory.ts` as carried or as deliberately left out, with the reason. That
 * is one of the two things standing between a new hand-entered field and a restore that
 * silently comes back without it, which is how the TER of a fund, the fees of a held line
 * and the fee and tax of an operation were all lost until this morning. The other is the
 * live roundtrip, which reads the same inventory and compares an export against it: this
 * file never opens an export, so a column filed as carried that the exporter stops
 * writing stays green here for ever.
 */

/** The scalar columns of a model. A relation field is not a column and is skipped. */
const SCALARS = new Set([
  'String',
  'Int',
  'Boolean',
  'DateTime',
  'Decimal',
  'Json',
  'Float',
  'BigInt',
  'Bytes',
]);

function schemaColumns(): Map<string, string[]> {
  const schema = readFileSync(join(__dirname, '../../prisma/schema.prisma'), 'utf8');
  const models = new Map<string, string[]>();
  for (const m of schema.matchAll(/^model (\w+) \{(.*?)^\}/gms)) {
    const columns: string[] = [];
    for (const raw of m[2]!.split('\n')) {
      const line = raw.trim();
      if (!line || line.startsWith('//') || line.startsWith('@@')) continue;
      const [name, type] = line.split(/\s+/);
      if (!name || !type) continue;
      if (SCALARS.has(type.replace(/[?[\]]/g, ''))) columns.push(name);
    }
    models.set(m[1]!, columns);
  }
  return models;
}

describe('what a backup carries', () => {
  const models = schemaColumns();

  it('knows every model the schema declares', () => {
    expect([...models.keys()].sort()).toEqual(Object.keys(INVENTORY).sort());
  });

  it.each([...schemaColumns().keys()])('accounts for every column of %s', (model) => {
    const entry = INVENTORY[model]!;
    const declared = [...Object.keys(entry.carried), ...Object.keys(entry.leftOut)];
    // Every column is on exactly one of the two lists. A new one is on neither, and
    // that is the failure this file exists for: say whether a backup carries it.
    expect(declared.sort()).toEqual([...models.get(model)!].sort());
    expect(declared).toHaveLength(new Set(declared).size);
  });

  it('gives a reason for every column it leaves out', () => {
    for (const [model, entry] of Object.entries(INVENTORY)) {
      for (const [column, reason] of Object.entries(entry.leftOut)) {
        expect(reason.length, `${model}.${column}`).toBeGreaterThan(20);
      }
    }
  });
});
