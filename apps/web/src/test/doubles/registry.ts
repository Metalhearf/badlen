/**
 * Where the shared test doubles put themselves back to their starting state, and where
 * they let go of the module they stand in front of.
 *
 * The suite runs with `isolate: false`, so one module registry serves every file a
 * worker runs and a double lives as long as the worker does. A double that kept what
 * the previous file taught it would make a green test out of its neighbour's setup,
 * which is the one thing this suite cannot afford. `vitest.setup.ts` runs the whole
 * reset registry before each test, and it runs before any hook a test file registers,
 * so a file still has the last word on how its own double answers -- from a
 * `beforeEach`, never from a `beforeAll` or from module scope, both of which this
 * wipes.
 *
 * The reload registry answers a different need. A double that delegates holds the real
 * module it delegates to, and `vi.resetModules()` does not re-run a mock factory, so
 * that copy would outlive the page load a suite was staging. `reloadModuleGraph()` in
 * ../modules.ts is what a suite calls instead, and it comes through here.
 *
 * Both sets are on `globalThis`, for that same reason: after a reset the setup file
 * would otherwise hold one copy of this module and the reloaded doubles register into
 * another.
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
