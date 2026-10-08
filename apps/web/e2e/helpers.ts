import { readFileSync } from 'node:fs';
import { expect, type Page } from '@playwright/test';

/**
 * Two ways into the app.
 *
 * The read-only demo account is seeded by the API and always available, so every
 * test that only reads uses it and needs no secret. Tests that write, or that
 * exercise password login itself, need a real account: pass its login through
 * E2E_USER and its password through E2E_PASSWORD. They skip themselves when the
 * password is missing rather than failing on a 401.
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
  // The sidebar navigation only exists once authenticated.
  await expect(page.getByRole('link', { name: 'Synthèse' })).toBeVisible();
}

/** One-click sign-in as the seeded demo user (read-only, no credentials). */
export async function loginDemo(page: Page): Promise<void> {
  await page.goto('/connexion');
  await page.getByRole('button', { name: 'Découvrir la démo' }).click();
  await expect(page.getByRole('link', { name: 'Synthèse' })).toBeVisible();
}

/**
 * One entry of a locale bundle, by key, or a failure naming the key that went missing.
 *
 * The bundles are records, so indexing one yields `T | undefined`. Handing that
 * `undefined` to a locator is not an error Playwright reports: `getByRole('heading',
 * { name: undefined })` matches every heading on the page, so a key renamed out of the
 * locale turns an assertion into a tautology that keeps passing. Asking through here
 * fails on the key instead.
 */
export function fromLocale<T>(bundle: Record<string, T>, key: string): T {
  const entry = bundle[key];
  if (entry === undefined) throw new Error(`missing locale key: ${key}`);
  return entry;
}

/**
 * The progression strings, read from the locale file the app itself renders. Tier
 * names and row labels are wording, and wording gets rewritten: a test that copies
 * them in becomes a second, silent source of truth that fails the day the first one
 * changes. Reading them here means a rename moves the assertion with it.
 */
export const progressFr = JSON.parse(
  readFileSync(new URL('../src/i18n/locales/fr/progress.json', import.meta.url), 'utf8'),
) as {
  capability: string;
  tiers: Record<string, { name: string; blurb: string; capability: string }>;
  items: Record<string, { label: string }>;
};

/** The four tiers, in the fixed order the page lists them. */
export const TIER_KEYS = ['1', '2', '3', '4'] as const;

/** The wealth strings, read from the locale for the same reason as `progressFr`:
 * the money journeys anchor on the gross/net picker and on the accounts card by
 * their visible label, and a reworded label should move the anchor with it. */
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

/** The transactions-page strings, read from the locale for the same reason as `wealthFr`:
 * the three one-line gestures anchor on button names and dialog titles, and a reworded
 * label should move the anchor with it rather than break the spec. */
export const pagesFr = JSON.parse(
  readFileSync(new URL('../src/i18n/locales/fr/pages.json', import.meta.url), 'utf8'),
) as Record<string, string>;

/** The goals-page strings, read from the locale for the same reason as `wealthFr`:
 * the two dialogs that hold a slider are opened by a button name and an aria-label,
 * and a reworded one should move the anchor with it. */
export const goalsFr = JSON.parse(
  readFileSync(new URL('../src/i18n/locales/fr/goals.json', import.meta.url), 'utf8'),
) as {
  goal: { add: string };
  cushion: { filled: { edit: string } };
};

/**
 * The pages of the app two suites walk, as one list, derived by `routes.ts`.
 *
 * Those suites walk all of them and would otherwise each keep their own copy: the
 * content-security-policy walk and the accessibility audit. A route added to one
 * copy and not the other is a page nobody checks, so the inventory lives there.
 */
export { APP_ROUTES, PUBLIC_ROUTES } from './routes';
