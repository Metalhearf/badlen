import { afterEach, beforeEach, vi } from 'vitest';
import { onDoubleReset } from './registry';

/**
 * The one double of `i18n`: the real instance, and a `switchLanguage` that is the real
 * one until a file calls `stubSwitchLanguage`. Only the sign-in screen's suite stubs
 * it, to hold the wiring around a fetch that fails; what the fetch itself does is held
 * against the real thing by i18n/localeBundles.test.ts.
 */
const actual = await vi.importActual<typeof import('../../i18n')>('../../i18n');
await actual.i18nReady;

export default actual.default;
/** @double Reached as `i18n`'s own export, through the `vi.mock` in vitest.setup.ts. */
export const i18nReady = actual.i18nReady;

declare global {
  var __badlenI18n: typeof actual.default | undefined;
}

// Named on `globalThis` so the setup file can put the language back after every test
// without importing this module, which would build an i18next for a suite that never
// renders a word.
globalThis.__badlenI18n = actual.default;

type Switch = typeof actual.switchLanguage;

interface Store {
  replacement: Switch | null;
}

declare global {
  var __badlenI18nDouble: Store | undefined;
}

// Pinned, unlike `actual`: eight suites call `vi.resetModules()`, and the file holding
// the spy must keep the handle it asserts on. `actual` is deliberately left to be
// rebuilt there, which is what those suites already got from the unmocked module.
const store: Store = (globalThis.__badlenI18nDouble ??= { replacement: null });

/** @double Reached as `i18n`'s own export, through the `vi.mock` in vitest.setup.ts. */
export const switchLanguage: Switch = (lng, onLoaded) =>
  (store.replacement ?? actual.switchLanguage)(lng, onLoaded);

/** Stands in for the fetch-and-apply, for the file that calls this and no other. */
export function stubSwitchLanguage(replacement: Switch): void {
  store.replacement = replacement;
  beforeEach(() => {
    store.replacement = replacement;
  });
  afterEach(() => {
    store.replacement = null;
  });
}

onDoubleReset(() => {
  store.replacement = null;
});
