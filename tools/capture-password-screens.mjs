/**
 * Photographs the three screens where a password is chosen, in both themes and at both
 * widths, so a change to the password policy can be read rather than described.
 *
 * Driven for real: it signs in, walks to the settings tab, and asserts that the field
 * it came for is on the page before the shutter opens. A capture that found nothing is
 * a failure here and not a blank PNG, because a green run over an inert selector is
 * exactly how a screenshot lies.
 *
 * Run it from the Playwright image, which is where a browser exists on this machine:
 *
 *   docker run --rm --network host -v "$PWD:$PWD" -w "$PWD" \
 *     -e CHROMIUM_PATH=/ms-playwright/chromium-1234/chrome-linux64/chrome \
 *     mcr.microsoft.com/playwright:v1.62.0-noble \
 *     node tools/capture-password-screens.mjs <out-dir>
 *
 * WEB_URL, E2E_USER and E2E_PASSWORD name the instance to photograph: your own dev
 * pair, never the owner's.
 */
import { createRequire } from 'node:module';
import { mkdir } from 'node:fs/promises';

// Playwright belongs to the web workspace, resolved from there the way
// tools/responsive.mjs resolves it: this file then needs no dependency of its own and
// still resolves when the repo is mounted read-only inside the Playwright image.
const { chromium } = createRequire(new URL('../apps/web/package.json', import.meta.url))(
  '@playwright/test',
);

const OUT = process.argv[2] ?? 'screens';
const WEB = process.env.WEB_URL ?? 'http://localhost:5273';
const USER = process.env.E2E_USER ?? '';
const PASSWORD = process.env.E2E_PASSWORD ?? '';

const VIEWPORTS = [
  { name: '1280', width: 1280, height: 900 },
  { name: '390', width: 390, height: 844 },
];
const THEMES = ['light', 'dark'];

/** Fails loudly rather than photographing a page that never rendered what we came for. */
async function present(page, selector) {
  await page.waitForSelector(selector, { state: 'visible', timeout: 15_000 });
  const count = await page.locator(selector).count();
  if (count === 0) throw new Error(`selector matched nothing: ${selector}`);
}

async function shoot(page, name) {
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.mouse.move(0, 0);
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${OUT}/${name}.png`, fullPage: true });
  console.log(`  ${name}.png`);
}

async function main() {
  await mkdir(OUT, { recursive: true });
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH,
    args: ['--no-sandbox'],
  });

  for (const theme of THEMES) {
    for (const vp of VIEWPORTS) {
      const context = await browser.newContext({
        viewport: { width: vp.width, height: vp.height },
        hasTouch: vp.width < 900,
        isMobile: vp.width < 900,
        deviceScaleFactor: 2,
      });
      // The theme is read from storage on the first paint, so it is written before any
      // page of the app is loaded, not toggled afterwards.
      await context.addInitScript((mode) => {
        window.localStorage.setItem('badlen-theme-mode', mode);
        window.localStorage.setItem('badlen:pref:lang', 'fr');
      }, theme);
      const page = await context.newPage();
      const tag = `${theme}-${vp.name}`;
      console.log(`${tag}:`);

      // 1. Sign-up: the password field is the one behind the "create an account" switch.
      await page.goto(`${WEB}/connexion`, { waitUntil: 'networkidle' });
      await page.getByRole('button', { name: /créer un compte|create an account/i }).click();
      await present(page, '#password');
      await present(page, '#email');
      await shoot(page, `signup-${tag}`);

      // 2. Reset: the token is never checked before the form is drawn, so any string
      // gets us the two fields.
      await page.goto(`${WEB}/reinitialiser?token=capture`, { waitUntil: 'networkidle' });
      await present(page, '#password');
      await present(page, '#confirm');
      await shoot(page, `reset-${tag}`);

      // 3. Change: behind a sign-in, on the account tab.
      if (USER && PASSWORD) {
        await page.goto(`${WEB}/connexion`, { waitUntil: 'networkidle' });
        await present(page, '#identifier');
        await page.fill('#identifier', USER);
        await page.fill('#password', PASSWORD);
        await page.getByRole('button', { name: /se connecter|sign in/i }).click();
        await page.waitForURL((u) => !u.pathname.startsWith('/connexion'), { timeout: 20_000 });
        await page.goto(`${WEB}/reglages/securite`, { waitUntil: 'networkidle' });
        await present(page, '#pw-new');
        await page.locator('#pw-new').scrollIntoViewIfNeeded();
        await page.mouse.move(0, 0);
        await shoot(page, `change-${tag}`);
      } else {
        console.log('  change-*: skipped, set E2E_USER and E2E_PASSWORD');
      }

      await context.close();
    }
  }

  await browser.close();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
