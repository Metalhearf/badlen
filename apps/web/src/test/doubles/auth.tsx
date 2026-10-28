import type { ReactNode } from 'react';
import { afterEach, beforeEach, vi } from 'vitest';
import { setDemoSession, setReader } from '../../lib/demoSession';
import { onDoubleReload, onDoubleReset } from './registry';

/**
 * The one double of `auth/AuthProvider`. It delegates: with no session stubbed it is the
 * real provider (its own suites need that), and `stubSession` says who is signed in for
 * one file.
 */
const load = () =>
  vi.importActual<typeof import('../../auth/AuthProvider')>('../../auth/AuthProvider');

// A binding: a staged page load re-imports the provider against a fresh preferences store.
let actual = await load();

type AuthCtx = ReturnType<typeof actual.useAuth>;

interface Store {
  session: (() => object) | null;
}

declare global {
  var __badlenAuthDouble: Store | undefined;
}

// On `globalThis` for the reason given in ./api.ts.
const store: Store = (globalThis.__badlenAuthDouble ??= { session: null });

export const useAuth = (): AuthCtx => (store.session?.() ?? actual.useAuth()) as AuthCtx;

/** A stubbed session makes the provider a passthrough, with no `/auth/me` to wait for. */
export const AuthProvider = ({ children }: { children: ReactNode }) =>
  store.session ? children : <actual.AuthProvider>{children}</actual.AuthProvider>;

/** The real one, for the provider's own suite. */
export const startSessionCheck = () => actual.startSessionCheck();

/** Who is reading, for this file only; read at every `useAuth`, so a `let` may flip it. */
export function stubSession(session: () => object): void {
  // At once as well: one suite renders its shell at file load.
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
  // The provider publishes this from its render, which a stubbed session skips.
  setDemoSession(false);
  setReader(null);
});

onDoubleReload(async () => {
  actual = await load();
});
