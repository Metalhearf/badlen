import { describe, expect, it } from 'vitest';

/**
 * `tools/roundtrip.mjs` reads the schema only when someone runs it, and nothing in CI does:
 * four models stood undeclared there for a week. This holds its lists against the schema.
 */
const BENCH = new URL('../../../../tools/roundtrip.mjs', import.meta.url).href;

describe('the roundtrip bench', () => {
  it('declares, expects and counts every model of the schema', async () => {
    const bench = await import(BENCH);
    // Throws on a model or a column the bench does not know.
    const models = [...bench.comparedColumns().keys()].sort();
    const census = await bench.census({ query: async () => ({ rows: [] }) }, 'nobody');

    expect(Object.keys(bench.EXPECTATION).sort()).toEqual(models);
    expect(Object.keys(census).sort()).toEqual(models);
  });
});
