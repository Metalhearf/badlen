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
export const DEV_USER = {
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
