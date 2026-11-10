import { afterEach, beforeEach } from 'vitest';

/** Runs the enclosing suite's tests on a clock set to `zone`, and puts the zone back after each. */
export function readerInZone(zone: string): void {
  let saved: string | undefined;
  beforeEach(() => {
    saved = process.env.TZ;
    process.env.TZ = zone;
  });
  afterEach(() => {
    if (saved === undefined) delete process.env.TZ;
    else process.env.TZ = saved;
  });
}
