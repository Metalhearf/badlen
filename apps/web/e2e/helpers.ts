import { readFileSync } from 'node:fs';
import { expect, type Page } from '@playwright/test';

/**
 * Two ways into the app: the seeded demo account (DEMO_SEED_ENABLED), for every test that
 * only reads, and a real account (E2E_USER, E2E_PASSWORD) for writes and password sign-in.
 * Those skip themselves without the password rather than failing on a 401.
 */
const DEV_USER = {
  identifier: process.env.E2E_USER ?? '',
  password: process.env.E2E_PASSWORD ?? '',
};

export const hasDevCredentials = DEV_USER.identifier.length > 0 && DEV_USER.password.length > 0;

/** Log in through the sign-in form and wait for the app shell to render. */
export async function login(page: Page): Promise<void> {
  await page.goto('/connexion');
  await page.locator('#identifier').fill(DEV_USER.identifier);
  await page.locator('#password').fill(DEV_USER.password);
  await page.locator('button[type=submit]').click();
  await expect(page.getByRole('link', { name: 'Synthèse' })).toBeVisible();
}

/** Sign-in as the seeded demo user, through the route the online demo opens itself with. */
export async function loginDemo(page: Page): Promise<void> {
  expect((await page.request.post('/api/auth/demo')).ok()).toBe(true);
  await page.goto('/');
  await expect(page.getByRole('link', { name: 'Synthèse' })).toBeVisible();
}

/**
 * One entry of a locale bundle, or a failure naming the missing key: a locator handed
 * `{ name: undefined }` matches every heading, and the assertion keeps passing.
 */
export function fromLocale<T>(bundle: Record<string, T>, key: string): T {
  const entry = bundle[key];
  if (entry === undefined) throw new Error(`missing locale key: ${key}`);
  return entry;
}

/**
 * The progression strings, read from the locale the app renders, so a reworded label
 * moves the assertion with it rather than leaving a second source of truth.
 */
export const progressFr = JSON.parse(
  readFileSync(new URL('../src/i18n/locales/fr/progress.json', import.meta.url), 'utf8'),
) as {
  capability: string;
  title: string;
  seeProgress: string;
  tiers: Record<string, { name: string; blurb: string; capability: string }>;
  items: Record<string, { label: string }>;
};

/** The four tiers, in the fixed order the page lists them. */
export const TIER_KEYS = ['1', '2', '3', '4'] as const;

/** The wealth strings, read from the locale for the same reason as `progressFr`. */
export const wealthFr = JSON.parse(
  readFileSync(new URL('../src/i18n/locales/fr/wealth.json', import.meta.url), 'utf8'),
) as {
  netWorth: { net: string; gross: string };
  addManual: { submit: string };
  add: { title: string; tiles: Record<string, { title: string }> };
  accounts: {
    complete: string;
    blank: { action: string };
    /** The tab labels, so a walk to one of an account's tabs names it from the locale. */
    tab: Record<string, string>;
    manage: {
      archive: string;
      unarchive: string;
      delete: string;
      deleteBody: string;
    };
  };
};

/** The settings labels, read from the locale for the same reason. */
export const settingsFr = JSON.parse(
  readFileSync(new URL('../src/i18n/locales/fr/settings.json', import.meta.url), 'utf8'),
) as Record<string, string>;

/** The sidebar's own labels, read from the locale for the same reason. */
export const commonFr = JSON.parse(
  readFileSync(new URL('../src/i18n/locales/fr/common.json', import.meta.url), 'utf8'),
) as Record<string, string>;

/** The transactions-page strings, read from the locale for the same reason. */
export const pagesFr = JSON.parse(
  readFileSync(new URL('../src/i18n/locales/fr/pages.json', import.meta.url), 'utf8'),
) as Record<string, string>;

/** The goals-page strings, read from the locale for the same reason. */
export const goalsFr = JSON.parse(
  readFileSync(new URL('../src/i18n/locales/fr/goals.json', import.meta.url), 'utf8'),
) as {
  goal: { add: string };
  cushion: { filled: { edit: string } };
};

/** The pages two suites walk (CSP and accessibility), as one list derived by `routes.ts`. */
export { APP_ROUTES, PUBLIC_ROUTES } from './routes';
