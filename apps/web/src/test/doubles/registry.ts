/**
 * Where the shared test doubles put themselves back to their starting state.
 *
 * The suite runs with `isolate: false`, so one module registry serves every file a
 * worker runs and a double lives as long as the worker does. A double that kept what
 * the previous file taught it would make a green test out of its neighbour's setup,
 * which is the one thing this suite cannot afford. `vitest.setup.ts` runs the whole
 * registry before each test, and it runs before any hook a test file registers, so a
 * file still has the last word on how its own double answers -- from a `beforeEach`,
 * never from a `beforeAll` or from module scope, both of which this wipes.
 *
 * The set is on `globalThis` for the same reason the doubles' own state is: eight
 * suites call `vi.resetModules()`, which would otherwise leave the setup file holding
 * one copy of this module and the reloaded doubles registering into another.
 */
declare global {
  var __badlenDoubleResets: Set<() => void> | undefined;
}

const resets: Set<() => void> = (globalThis.__badlenDoubleResets ??= new Set());

/** Called once by each double, as it is first imported. */
export function onDoubleReset(fn: () => void): void {
  resets.add(fn);
}

export function resetDoubles(): void {
  for (const fn of resets) fn();
}
