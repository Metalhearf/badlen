/**
 * Proves, in a real browser against a running instance, that the password policy locks
 * nobody out: the four-character demonstration account still signs in, and so does an
 * account holding a password shorter than the current minimum.
 *
 * The API suite proves the same thing over HTTP; this walks the screens a person walks,
 * because the minimum also exists as a `minLength` attribute on the sign-up field and an
 * attribute copied onto the sign-in field would refuse the owner before a request is
 * ever made — a failure no server-side test can see.
 *
 * Run it from the Playwright image, driving your own dev pair:
 *
 *   docker run --rm --network host -v "$PWD:$PWD" -w "$PWD" \
 *     -e WEB_URL=http://localhost:5273 -e LEGACY_USER=... -e LEGACY_PASSWORD=... \
 *     -e CHROMIUM_PATH=/ms-playwright/chromium-1234/chrome-linux64/chrome \
 *     mcr.microsoft.com/playwright:v1.62.0-noble node tools/check-legacy-passwords.mjs [out-dir]
 */
import { createRequire } from 'node:module';
import { mkdir } from 'node:fs/promises';

// Playwright belongs to the web workspace, resolved from there the way
// tools/responsive.mjs resolves it: this file then needs no dependency of its own and
// still resolves when the repo is mounted read-only inside the Playwright image.
const { chromium } = createRequire(new URL('../apps/web/package.json', import.meta.url))(
  '@playwright/test',
);

const WEB = process.env.WEB_URL ?? 'http://localhost:5273';
const OUT = process.argv[2] ?? '';
const LEGACY_USER = process.env.LEGACY_USER ?? '';
const LEGACY_PASSWORD = process.env.LEGACY_PASSWORD ?? '';

const signedIn = (url) => !new URL(url).pathname.startsWith('/connexion');

/**
 * The URL changes one commit before the application shell exists, so a screenshot taken
 * on `waitForURL` alone photographs an empty page and proves nothing. Wait for the shell
 * itself.
 */
async function shellIsUp(page) {
  await page.waitForSelector('main', { state: 'visible', timeout: 20_000 });
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(600);
}

async function signInThrough(page, identifier, password, label) {
  await page.goto(`${WEB}/connexion`, { waitUntil: 'networkidle' });
  await page.waitForSelector('#identifier', { state: 'visible', timeout: 15_000 });
  await page.fill('#identifier', identifier);
  await page.fill('#password', password);

  // The attribute that would refuse a legacy password before any request leaves.
  const min = await page.locator('#password').getAttribute('minlength');
  if (min !== null) throw new Error(`sign-in field carries minlength=${min}`);

  await page.getByRole('button', { name: /se connecter|sign in/i }).click();
  await page.waitForURL(signedIn, { timeout: 20_000 });
  await shellIsUp(page);
  console.log(`  ${label}: signed in, now at ${new URL(page.url()).pathname}`);
  if (OUT) await page.screenshot({ path: `${OUT}/${label}.png` });
  await page.context().clearCookies();
}

async function main() {
  if (OUT) await mkdir(OUT, { recursive: true });
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH,
    args: ['--no-sandbox'],
  });
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();

  // 1. The demonstration account, whose seeded password is four characters.
  await signInThrough(page, 'demo', 'demo', 'demo-typed');

  // 2. The same account through the one-click button, which is how a visitor enters it.
  await page.goto(`${WEB}/connexion`, { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: /découvrir la démo|try the demo/i }).click();
  await page.waitForURL(signedIn, { timeout: 20_000 });
  await shellIsUp(page);
  console.log(`  demo-button: signed in, now at ${new URL(page.url()).pathname}`);
  if (OUT) await page.screenshot({ path: `${OUT}/demo-button.png` });
  await context.clearCookies();

  // 3. An account holding a password shorter than the current minimum.
  if (LEGACY_USER && LEGACY_PASSWORD) {
    await signInThrough(page, LEGACY_USER, LEGACY_PASSWORD, 'legacy-account');
  } else {
    console.log('  legacy-account: skipped, set LEGACY_USER and LEGACY_PASSWORD');
  }

  await browser.close();
  console.log('nobody locked out');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
