import type { ReactNode } from 'react';
import { afterEach, beforeEach, vi } from 'vitest';
import { setDemoSession } from '../../lib/demoSession';
import { onDoubleReload, onDoubleReset } from './registry';

/**
 * The one double of `auth/AuthProvider`.
 *
 * Two dozen suites replaced this module to say who is reading, and under a shared
 * module registry only one of those replacements can win. So this one delegates: with
 * no session stubbed it *is* the real provider, which is what the three suites that
 * test the provider itself need, and `stubSession` is how every other suite says who
 * is signed in for the length of its own file.
 */
const load = () =>
  vi.importActual<typeof import('../../auth/AuthProvider')>('../../auth/AuthProvider');

// A binding rather than a constant: a suite staging a page load re-imports the provider
// expecting it to be bound to the preferences store it just re-imported too, and a
// frozen copy would leave the two talking past each other.
let actual = await load();

type AuthCtx = ReturnType<typeof actual.useAuth>;

interface Store {
  session: (() => object) | null;
}

declare global {
  var __badlenAuthDouble: Store | undefined;
}

// On `globalThis` for the reason given in ./api.ts: a staged page load would otherwise
// hand the code under test a second copy of this module.
const store: Store = (globalThis.__badlenAuthDouble ??= { session: null });

export const useAuth = (): AuthCtx => (store.session?.() ?? actual.useAuth()) as AuthCtx;

/**
 * A stubbed session makes the provider a passthrough: the screen under test is being
 * handed a reader, so there is no `/auth/me` to wait for.
 */
export const AuthProvider = ({ children }: { children: ReactNode }) =>
  store.session ? children : <actual.AuthProvider>{children}</actual.AuthProvider>;

/**
 * Who is reading, for the file that calls this and no other. The function is read at
 * every `useAuth`, so a suite that flips a `let` between its describes still answers
 * both ways.
 */
export function stubSession(session: () => object): void {
  // At once as well as before each test: one suite renders its shell at file load, to
  // pay for that module graph outside the first test that would otherwise be billed
  // for it, and there is no hook run yet when it does.
  store.session = session;
  beforeEach(() => {
    store.session = session;
  });
  afterEach(() => {
    store.session = null;
  });
}

onDoubleReset(() => {
  store.session = null;
  // The provider publishes this from its render and a stubbed session never renders it,
  // so a file that set it by hand would otherwise hand it to every file after it.
  setDemoSession(false);
});

onDoubleReload(async () => {
  actual = await load();
});
