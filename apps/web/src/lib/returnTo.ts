import type { Location } from 'react-router';

/** What ProtectedRoute leaves in the sign-in screen's location state. */
export interface ReturnState {
  from?: string;
}

export const returnStateOf = (at: Pick<Location, 'pathname' | 'search' | 'hash'>): ReturnState => ({
  from: `${at.pathname}${at.search}${at.hash}`,
});

/**
 * Where a sign-in goes: the page that was asked for, or the dashboard. Only an address of
 * this app qualifies; `//host` and a backslash would leave it, and the sign-in screens
 * themselves would loop.
 */
export function returnTarget(state: unknown): string {
  const from = (state as ReturnState | null)?.from;
  if (typeof from !== 'string' || !/^\/(?![/\\])/.test(from)) return '/';
  return from === '/connexion' || from.startsWith('/connexion?') ? '/' : from;
}
