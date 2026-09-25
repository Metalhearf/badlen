// @vitest-environment node
import { describe, expect, it } from 'vitest';
import {
  APP_ROUTES,
  PUBLIC_ROUTES,
  UNVISITED,
  coverageGaps,
  declaredRoutes,
} from '../../e2e/routes';

/**
 * The two end-to-end suites claim to walk every page. This is the claim, checked.
 *
 * `APP_ROUTES` used to be a list somebody kept up to date by hand, and somebody stopped:
 * `/objectifs`, eight category pages, three settings tabs and one tool had shipped
 * without entering it, so the accessibility audit and the CSP walk each reported a clean
 * run over a set of pages that no longer was the app. The list is read off App.tsx now,
 * and this is what fails when a route is declared that nothing can reach.
 */
describe('the end-to-end route inventory', () => {
  it('reaches every route the router declares', () => {
    const gaps = coverageGaps();
    expect(
      gaps,
      `declared in App.tsx but visited by no e2e route, and named in no UNVISITED reason:\n` +
        gaps.map((path) => `  ${path}`).join('\n'),
    ).toEqual([]);
  });

  it('gives a reason for every route it leaves out', () => {
    const declared = new Set(declaredRoutes().map((route) => route.path));
    for (const [path, why] of Object.entries(UNVISITED)) {
      expect(declared, `${path} is exempted but the router no longer declares it`).toContain(path);
      expect(why.length, path).toBeGreaterThan(20);
    }
  });

  it('walks concrete addresses and no patterns', () => {
    for (const route of [...APP_ROUTES, ...PUBLIC_ROUTES]) {
      expect(route, route).toMatch(/^\//);
      expect(route.includes(':'), route).toBe(false);
      expect(route.includes('*'), route).toBe(false);
    }
  });

  it('keeps the two lists apart', () => {
    expect(APP_ROUTES.filter((route) => PUBLIC_ROUTES.includes(route))).toEqual([]);
  });
});
