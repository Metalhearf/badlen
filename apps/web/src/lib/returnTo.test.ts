import { describe, expect, it } from 'vitest';
import { returnStateOf, returnTarget } from './returnTo';

/** Audit finding: a sign-in always landed on the dashboard, even after a session expiry. */
describe('where a sign-in goes', () => {
  it('goes back to the page that was asked for, query and fragment included', () => {
    const state = returnStateOf({ pathname: '/budget', search: '?periode=3m', hash: '#flux' });
    expect(returnTarget(state)).toBe('/budget?periode=3m#flux');
  });

  it('goes to the dashboard when nothing was asked for', () => {
    expect(returnTarget(null)).toBe('/');
    expect(returnTarget({})).toBe('/');
  });

  it.each(['//evil.example', '/\\evil.example', 'https://evil.example', 'budget'])(
    'never leaves the app: %s',
    (from) => {
      expect(returnTarget({ from })).toBe('/');
    },
  );

  it('does not send a reader back to a sign-in screen', () => {
    expect(returnTarget({ from: '/connexion' })).toBe('/');
    expect(returnTarget({ from: '/connexion?x=1' })).toBe('/');
  });
});
