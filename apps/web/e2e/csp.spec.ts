import { test, expect, type Page } from '@playwright/test';
import { login, APP_ROUTES, PUBLIC_ROUTES } from './helpers';

/**
 * The content security policy, walked in a real browser.
 *
 * This is the only test in the repository that can catch what a wrong policy does,
 * because a blocked script or stylesheet is not an error the app can see: the page
 * simply comes up blank, in production, for everybody. So every route is visited and
 * every violation the browser reports is collected.
 *
 * It signs in as a real account, since the image seeds no demonstration account. It skips
 * unless the app is served with the policy, which the Vite dev server is not: the header
 * comes from the API process that also serves the compiled app. To run it for real, build
 * the web app, start the API with WEB_DIST pointing at that build, make the account with
 * `seed-user.mjs` (E2E_API_URL at that API), then:
 *
 *   E2E_USER=… E2E_PASSWORD=… E2E_BASE_URL=http://localhost:3001 \
 *     pnpm --filter @badlen/web test:e2e csp.spec.ts
 */
/**
 * The budget of the walk below, which visits every route of the app while the three
 * other tests here visit one page each: the suite's default of 30 s is sized for those,
 * and this one outgrew it silently as the route table grew. Sized from the list itself,
 * so a route added tomorrow brings its own allowance.
 *
 * Measured against the production image on a two-core machine: 401 ms a route on
 * average over 67 navigations, 1.2 s for the slowest, 27 s for the whole walk. A second
 * a route plus 20 s for the browser, the sign-in and the chart leaves about three times
 * what it takes. Nothing waits on this number when the policy is wrong: a blank page is
 * already refused by the 7 s `expect` timeout.
 */
const ROUTE_BUDGET_MS = 1_000;
const WALK_OVERHEAD_MS = 20_000;

let served = false;

test.beforeAll(async ({ request }) => {
  const res = await request.get('/connexion');
  served = Boolean(res.headers()['content-security-policy']);
});

/** Every violation the browser raises, from the event and from the console alike. */
async function collectViolations(page: Page): Promise<string[]> {
  const found: string[] = [];
  await page.exposeFunction('__cspViolation', (v: string) => found.push(v));
  await page.addInitScript(() => {
    document.addEventListener('securitypolicyviolation', (e) => {
      (window as unknown as { __cspViolation: (v: string) => void }).__cspViolation(
        `${location.pathname}: ${e.effectiveDirective} blocked ${e.blockedURI}`,
      );
    });
  });
  page.on('console', (msg) => {
    if (msg.type() === 'error' && /content security policy|refused to/i.test(msg.text())) {
      found.push(`${page.url()}: ${msg.text()}`);
    }
  });
  return found;
}

/** Navigates and fails on a blank page, which is what a wrong policy produces. */
async function visit(page: Page, path: string): Promise<void> {
  await page.goto(path, { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#root > *').first()).toBeVisible();
}

test.describe('content security policy', () => {
  test('holds on every route, with the charts drawn', async ({ page }) => {
    test.setTimeout(
      WALK_OVERHEAD_MS + ROUTE_BUDGET_MS * (PUBLIC_ROUTES.length + APP_ROUTES.length),
    );
    test.skip(!served, 'no policy on this origin: run against the API serving the built app');
    const violations = await collectViolations(page);

    for (const route of PUBLIC_ROUTES) await visit(page, route);

    await login(page);
    for (const route of APP_ROUTES) await visit(page, route);

    // The charts are the heaviest thing on the page and the likeliest to need something
    // the policy refuses, so one of them has to be really drawn, not merely mounted.
    // Not /evolution: a new account has no history there, hence no chart.
    await visit(page, '/projections');
    await expect(page.locator('.recharts-wrapper').first()).toBeVisible();

    expect(violations, violations.join('\n')).toEqual([]);
  });

  test('survives a reload on an inner page, so the service worker is exercised', async ({
    page,
  }) => {
    test.skip(!served, 'no policy on this origin: run against the API serving the built app');
    const violations = await collectViolations(page);

    await login(page);
    await visit(page, '/evolution');
    // The worker installs on the first load and takes control from the next one.
    await expect
      .poll(
        () =>
          page.evaluate(() =>
            navigator.serviceWorker.getRegistration().then((r) => r?.active?.state ?? null),
          ),
        {
          timeout: 15_000,
        },
      )
      .toBe('activated');

    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(page.locator('#root > *').first()).toBeVisible();
    const controller = await page.evaluate(
      () => navigator.serviceWorker.controller?.scriptURL ?? null,
    );
    expect(controller).toContain('/sw.js');

    expect(violations, violations.join('\n')).toEqual([]);
  });

  /**
   * The rescue screen is the only screen in the app that has to work with nothing
   * loaded, and its button was an `onclick` attribute, which this policy drops. Pressed
   * under a test policy that allows inline script it looked fine; here it is pressed
   * under the one the reader gets.
   */
  test('reloads from the rescue screen, whose button is all the reader has', async ({ page }) => {
    test.skip(!served, 'no policy on this origin: run against the API serving the built app');
    const violations = await collectViolations(page);

    // Each language is one chunk named after its directory. Refusing both is the state
    // the rescue screen exists for: the app cannot translate a single word.
    let refuse = true;
    await page.route(/\/assets\/(fr|en)-[^/]*\.js(\?|$)/, (route) =>
      refuse ? route.abort() : route.continue(),
    );

    await page.goto('/connexion', { waitUntil: 'domcontentloaded' });
    const reload = page.getByRole('button', { name: 'Recharger / Reload' });
    await expect(reload).toBeVisible();

    refuse = false;
    await reload.click();
    // The app comes back, which only happens if the button really acted.
    await expect(page.getByRole('button', { name: 'Recharger / Reload' })).toHaveCount(0);
    await expect(page.locator('#root form').first()).toBeVisible();

    expect(violations, violations.join('\n')).toEqual([]);
  });

  test('decodes a data: image, which the 2FA QR code and the chart export are', async ({
    page,
  }) => {
    test.skip(!served, 'no policy on this origin: run against the API serving the built app');
    const violations = await collectViolations(page);

    await login(page);
    await visit(page, '/reglages/securite');
    // The same mechanism the enrolment QR uses (a PNG data URL loaded into an Image),
    // exercised without asking the API to mint a real secret.
    const width = await page.evaluate(async () => {
      const img = new Image();
      img.src =
        'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=';
      await img.decode().catch(() => undefined);
      return img.naturalWidth;
    });
    expect(width).toBeGreaterThan(0);

    expect(violations, violations.join('\n')).toEqual([]);
  });
});
