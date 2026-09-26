import { vi } from 'vitest';
import { reloadDoubles } from './doubles/registry';

/**
 * A fresh copy of the module graph, which is what a fresh page load is.
 *
 * Eight suites stage one: a module that seeds itself at import, a subscription taken as
 * a module loads, a fact reported at most once a load. `vi.resetModules()` alone is no
 * longer enough, because it does not re-run a mock factory: the doubles the setup file
 * installs would survive the reset still holding the copy of the real module they were
 * delegating to, and the suite would be handed the page it had just left.
 */
export async function reloadModuleGraph(): Promise<void> {
  vi.resetModules();
  await reloadDoubles();
}
