import type { ReactNode } from 'react';
import { afterEach, beforeEach, vi } from 'vitest';
import { onDoubleReset } from './registry';

/**
 * The one double of `auth/AuthProvider`.
 *
 * Twenty-three suites replaced this module to say who is reading, and under a shared
 * module registry only one of those replacements can win. So this one delegates: with
 * no session stubbed it *is* the real provider, which is what the three suites that
 * test the provider itself need, and `stubSession` is how every other suite says who
 * is signed in for the length of its own file.
 */
const actual =
  await vi.importActual<typeof import('../../auth/AuthProvider')>('../../auth/AuthProvider');

type AuthCtx = ReturnType<typeof actual.useAuth>;

interface Store {
  session: (() => object) | null;
}

declare global {
  var __badlenAuthDouble: Store | undefined;
}

// On `globalThis` for the reason given in ./api.ts: `vi.resetModules()` would otherwise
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
});
