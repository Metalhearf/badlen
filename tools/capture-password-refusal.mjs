/**
 * Photographs what a reader actually sees when the strength check turns their password
 * down, on the screen where most readers meet it: sign-up.
 *
 * The point of the picture is the sentence. The check names the piece of the password
 * that gives it away, and a screenshot is the only way to tell "the refusal reaches the
 * form, in the reader's language, next to the field" from "the API returned 400".
 *
 * It types a different weak password per shot, so the four images are four different
 * refusals rather than the same one four times, and it asserts the banner is on screen
 * before the shutter opens.
 *
 * Run it from the Playwright image, driving your own dev pair:
 *
 *   docker run --rm --network host -v "$PWD:$PWD" -w "$PWD" \
 *     -e WEB_URL=http://localhost:5273 \
 *     -e CHROMIUM_PATH=/ms-playwright/chromium-1234/chrome-linux64/chrome \
 *     mcr.microsoft.com/playwright:v1.62.0-noble \
 *     node tools/capture-password-refusal.mjs <out-dir>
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

const VIEWPORTS = [
  { name: '1280', width: 1280, height: 900 },
  { name: '390', width: 390, height: 844 },
];
const THEMES = ['light', 'dark'];

/** One weak password per shot, each refused for a different reason. */
const WEAK = [
  'motdepasse12345',
  'azertyuiopqsdfg',
  'badlen2026badlen',
  'bonjourbonjour1!',
];

async function main() {
  await mkdir(OUT, { recursive: true });
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH,
    args: ['--no-sandbox'],
  });

  let shot = 0;
  for (const theme of THEMES) {
    for (const vp of VIEWPORTS) {
      const context = await browser.newContext({
        viewport: { width: vp.width, height: vp.height },
        hasTouch: vp.width < 900,
        isMobile: vp.width < 900,
        deviceScaleFactor: 2,
      });
      await context.addInitScript((mode) => {
        window.localStorage.setItem('badlen-theme-mode', mode);
        window.localStorage.setItem('badlen:pref:lang', 'fr');
      }, theme);
      const page = await context.newPage();
      const tag = `${theme}-${vp.name}`;

      await page.goto(`${WEB}/connexion`, { waitUntil: 'networkidle' });
      await page.getByRole('button', { name: /créer un compte|create an account/i }).click();
      await page.waitForSelector('#password', { state: 'visible', timeout: 15_000 });

      const password = WEAK[shot % WEAK.length];
      const stamp = Date.now().toString(36).slice(-5);
      await page.fill('#email', `refus-${stamp}@example.test`);
      await page.fill('#username', `refus${stamp}`);
      await page.fill('#password', password);
      await page.getByRole('button', { name: /créer le compte|create the account/i }).click();

      // The refusal, and not merely the absence of a navigation: a banner with text in it.
      const banner = page.locator('[role="alert"]');
      await banner.waitFor({ state: 'visible', timeout: 20_000 });
      const said = (await banner.first().textContent())?.trim() ?? '';
      if (said.length < 20) throw new Error(`no refusal sentence on screen, got: ${said}`);
      console.log(`${tag}  ${password}\n    ${said}`);

      await page.mouse.move(0, 0);
      await page.waitForTimeout(300);
      await page.screenshot({ path: `${OUT}/refusal-${tag}.png`, fullPage: true });
      shot += 1;
      await context.close();
    }
  }

  await browser.close();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
