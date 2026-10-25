/**
 * Where the shared test doubles reset themselves and release the module they stand in
 * front of.
 *
 * Under `isolate: false` a double lives as long as the worker, so `vitest.setup.ts` runs
 * every reset before each test, ahead of any hook a file registers: a file sets its own
 * double from a `beforeEach`, never from `beforeAll` or module scope, which this wipes.
 *
 * The reloads exist because `vi.resetModules()` does not re-run a mock factory, so a
 * delegating double would keep its old real module; `reloadModuleGraph()` in ../modules.ts
 * comes through here. Both on `globalThis`, so a reset does not split this module in two.
 */
declare global {
  var __badlenDoubleResets: Set<() => void> | undefined;
  var __badlenDoubleReloads: Set<() => Promise<void>> | undefined;
}

const resets: Set<() => void> = (globalThis.__badlenDoubleResets ??= new Set());
const reloads: Set<() => Promise<void>> = (globalThis.__badlenDoubleReloads ??= new Set());

/** Called once by each double, as it is first imported. */
export function onDoubleReset(fn: () => void): void {
  resets.add(fn);
}

/** Called once by each double that delegates to a real module. */
export function onDoubleReload(fn: () => Promise<void>): void {
  reloads.add(fn);
}

export function resetDoubles(): void {
  for (const fn of resets) fn();
}

export async function reloadDoubles(): Promise<void> {
  for (const fn of reloads) await fn();
}
