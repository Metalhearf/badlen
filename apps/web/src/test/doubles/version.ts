import { vi } from 'vitest';
import { onDoubleReset } from './registry';

/**
 * The one double of `lib/version`: everything real except the reload, which jsdom
 * cannot perform and which would take the page under test away mid-assertion.
 */
const actual = await vi.importActual<typeof import('../../lib/version')>('../../lib/version');

export const { APP_VERSION, fetchServedVersion, readDismissedVersion, rememberDismissedVersion } =
  actual;

declare global {
  var __badlenVersionDouble: { reloadToLatest: ReturnType<typeof make> } | undefined;
}

const make = () => vi.fn(async () => {});

const store = (globalThis.__badlenVersionDouble ??= { reloadToLatest: make() });

export const { reloadToLatest } = store;

onDoubleReset(() => {
  reloadToLatest.mockReset();
});
