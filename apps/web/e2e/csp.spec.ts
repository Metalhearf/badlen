import { test, expect, type Page } from '@playwright/test';
import { loginDemo } from './helpers';
import courseFr from '../src/i18n/locales/fr/course.json' with { type: 'json' };

/**
 * The content security policy, walked in a real browser.
 *
 * This is the only test in the repository that can catch what a wrong policy does,
 * because a blocked script or stylesheet is not an error the app can see: the page
 * simply comes up blank, in production, for everybody. So every route is visited and
 * every violation the browser reports is collected.
 *
 * It skips unless the app is served with the policy, which the Vite dev server is not:
 * the header comes from the API process that also serves the compiled app. To run it
 * for real, build the web app, start the API with WEB_DIST pointing at that build,
 * then:
 *
 *   E2E_BASE_URL=http://localhost:3001 pnpm --filter @badlen/web test:e2e csp.spec.ts
 */
const TOOLS = [
  'simulateur-patrimoine',
  'interets-composes',
  'objectif-epargne',
  'pret-immobilier',
  'budget-mensuel',
  'erosion-monetaire',
  'regle-72',
];
const CHAPTERS = Object.values(courseFr.chapters).map((c) => c.slug);
// ?tab= slugs, French on purpose: they are user-visible URL.
const TAB_SLUGS = ['profil', 'compte', 'cles', 'preferences', 'securite', 'apropos'];

const ROUTES = [
  '/',
  '/conseils',
  '/immobilier',
  '/frais',
  '/patrimoine',
  '/patrimoine/positions',
  '/ajouter',
  '/ajouter/courant',
  '/ajouter/titres',
  '/ajouter/crypto',
  '/transactions',
  '/categories',
  '/budget',
  '/evolution',
  '/performance',
  '/projections',
  ...TOOLS.map((s) => `/outils/${s}`),
  '/apprendre',
  '/apprendre/concepts',
  '/apprendre/glossaire',
  '/apprendre/pyramide',
  ...CHAPTERS.map((s) => `/apprendre/cours/${s}`),
  '/progression',
  ...TAB_SLUGS.map((t) => `/reglages?tab=${t}`),
  '/pas-une-route',
];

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
    test.skip(!served, 'no policy on this origin: run against the API serving the built app');
    const violations = await collectViolations(page);

    await visit(page, '/connexion');
    await visit(page, '/mot-de-passe-oublie');
    await visit(page, '/reinitialiser?token=deadbeef');

    await loginDemo(page);
    for (const route of ROUTES) await visit(page, route);

    // The charts are the heaviest thing on the page and the likeliest to need something
    // the policy refuses, so one of them has to be really drawn, not merely mounted.
    await visit(page, '/evolution');
    await expect(page.locator('.recharts-wrapper').first()).toBeVisible();

    expect(violations, violations.join('\n')).toEqual([]);
  });

  test('survives a reload on an inner page, so the service worker is exercised', async ({
    page,
  }) => {
    test.skip(!served, 'no policy on this origin: run against the API serving the built app');
    const violations = await collectViolations(page);

    await loginDemo(page);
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

  test('decodes a data: image, which the 2FA QR code and the chart export are', async ({
    page,
  }) => {
    test.skip(!served, 'no policy on this origin: run against the API serving the built app');
    const violations = await collectViolations(page);

    await loginDemo(page);
    await visit(page, '/reglages?tab=securite');
    // The same mechanism the enrolment QR uses (a PNG data URL loaded into an Image),
    // exercised without asking the API to mint a real secret for the demo account.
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
