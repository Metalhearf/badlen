import { test, expect } from '@playwright/test';
import { APP_ROUTES } from './routes';

/**
 * The static demonstration (`pnpm build:demo`), started for real: the API boots in a worker
 * of the page, so a dependency a browser lacks or a newly required variable fails here
 * rather than on demo.badlen.fr. Skips unless the origin serves that build:
 *
 *   pnpm --filter @badlen/web exec vite preview --config ../demo/preview.config.mjs --outDir ../demo/dist --host 127.0.0.1 --port 4173
 *   E2E_BASE_URL=http://127.0.0.1:4173 pnpm --filter @badlen/web test:e2e static-demo.spec.ts
 */
let served = false;

// The demonstration opens in the browser's language; the sentences below are French.
test.use({ locale: 'fr-FR' });

test.beforeAll(async ({ request }) => {
  const res = await request.get('/demo-api/worker.js');
  served = res.ok() && (res.headers()['content-type'] ?? '').includes('javascript');
});

test('opens on the sample figures, keeps a write over a reload, and forgets it on reset', async ({
  page,
  context,
  baseURL,
}) => {
  // CI sets E2E_STATIC_DEMO, so a build that lost its worker fails rather than skips.
  test.skip(!served && !process.env.E2E_STATIC_DEMO, 'not the static demonstration build');
  test.setTimeout(120_000);
  const outside: string[] = [];
  await context.route('**/*', (route) => {
    const { origin, hostname } = new URL(route.request().url());
    if (origin === new URL(baseURL!).origin) return route.continue();
    // The audience counter's script: `data-domains` keeps it from sending anything from here.
    if (hostname === 'umami.metalhearf.fr' && route.request().method() === 'GET')
      return route.continue();
    outside.push(route.request().url());
    return route.abort();
  });

  await page.goto('/operations');
  await expect(page.getByRole('progressbar')).toBeVisible();
  const count = page.getByText(/^\d+\ssur\s\d+$/).filter({ visible: true });
  await expect(count).toBeVisible({ timeout: 60_000 });
  const before = await count.textContent();

  // The database is the tab's own, so the demonstration may delete.
  await page
    .getByRole('button', { name: /^Supprimer / })
    .filter({ visible: true })
    .first()
    .click();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: /^Supprimer/ })
    .click();
  await expect(count).not.toHaveText(before!);
  const after = await count.textContent();

  // The tab's database survives a reload, the browser's own included.
  await page.reload();
  await expect(count).toHaveText(after!, { timeout: 60_000 });

  // A tab of its own starts from the pristine copy, not from this one's changes.
  const other = await context.newPage();
  await other.goto('/operations');
  await expect(other.getByText(/^\d+\ssur\s\d+$/).filter({ visible: true })).toHaveText(before!, {
    timeout: 60_000,
  });
  await other.close();

  await page.getByRole('button', { name: /^Démo/ }).click();
  await page.getByRole('button', { name: 'Remettre la démo à zéro' }).click();
  await expect(count).toHaveText(before!, { timeout: 60_000 });

  // Opting out of the audience count is a key Umami reads before it sends, and can be undone.
  await page.getByRole('button', { name: /^Démo/ }).click();
  await page.getByRole('button', { name: 'Ne pas compter mes visites' }).click();
  await expect(page.getByText('Vos visites ne sont plus comptées.')).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem('umami.disabled'))).toBe('1');
  await page.getByRole('button', { name: 'Annuler' }).click();
  expect(await page.evaluate(() => localStorage.getItem('umami.disabled'))).toBeNull();
  expect(outside).toEqual([]);
});

// A delete was answered before IndexedDB held it, so a reload straight after it lost it.
test('keeps a delete when the page reloads as soon as it is answered', async ({ page }) => {
  test.skip(!served && !process.env.E2E_STATIC_DEMO, 'not the static demonstration build');
  test.setTimeout(120_000);
  await page.goto('/operations');
  // The first write the demonstration answers, while the copy it opened on is still being saved.
  const before = await page.evaluate(async () => {
    const { rows, total } = await (await fetch('/api/transactions?limit=1')).json();
    const res = await fetch(`/api/transactions/${rows[0].id}`, { method: 'DELETE' });
    if (!res.ok) throw new Error(`the delete answered ${res.status}`);
    return total as number;
  });
  await page.reload();

  const count = page.getByText(/^\d+\ssur\s\d+$/).filter({ visible: true });
  await expect(count).toBeVisible({ timeout: 60_000 });
  const after = (await count.textContent())!.split('sur')[1]!.replace(/\D/g, '');
  expect(Number(after)).toBe(before - 1);
});

// A press on the chip once closed the panel its hover had opened: the browser took it for a press outside.
test('keeps the notice open when the hovered chip is pressed', async ({ page }) => {
  test.skip(!served && !process.env.E2E_STATIC_DEMO, 'not the static demonstration build');
  test.setTimeout(120_000);
  await page.goto('/');
  const chip = page.getByRole('button', { name: /^Démo/ });
  const reset = page.getByRole('button', { name: 'Remettre la démo à zéro' });
  await chip.hover({ timeout: 60_000 });
  await expect(reset).toBeVisible();
  await chip.click();
  await expect(reset).toBeVisible();
  await expect(chip).toHaveAttribute('aria-expanded', 'true');
});

// A text[] column read back through the PGlite shim once came out empty, which unlinked every goal.
test('keeps the account the safety cushion is linked to', async ({ page }) => {
  test.skip(!served && !process.env.E2E_STATIC_DEMO, 'not the static demonstration build');
  test.setTimeout(120_000);
  await page.goto('/');
  await expect(page.getByText('Matelas de sécurité').first()).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText(/Liez un compte à votre matelas/)).toHaveCount(0);
  const cushion = await page.evaluate(
    async () => (await (await fetch('/api/goals')).json()).cushion,
  );
  expect(cushion.accountIds).toHaveLength(1);
});

// The bank key is the seed's last step, and sealing it once failed in the browser.
test('seeds the demonstration to its last step', async ({ page }) => {
  test.skip(!served && !process.env.E2E_STATIC_DEMO, 'not the static demonstration build');
  test.setTimeout(120_000);
  const failures: string[] = [];
  page.on('console', (m) => m.text().includes('Demo seeding failed') && failures.push(m.text()));
  await page.goto('/');
  await expect(page.getByText('Matelas de sécurité').first()).toBeVisible({ timeout: 60_000 });
  const creds = await page.evaluate(async () => (await fetch('/api/credentials')).json());
  expect(creds).toContainEqual(
    expect.objectContaining({ provider: 'enablebanking', readable: true }),
  );
  expect(failures).toEqual([]);
});

// /evolution once answered 500 for a Node global the worker lacked, and no test opened it.
test('answers every screen without a server error', async ({ page }) => {
  test.skip(!served && !process.env.E2E_STATIC_DEMO, 'not the static demonstration build');
  test.setTimeout(60_000 + 3_000 * APP_ROUTES.length);
  // Requests to the API never reach the network here: they are messages to the worker.
  await page.addInitScript(() => {
    const seen = { pending: 0, last: 0, failed: [] as string[] };
    Object.assign(window, { __demoApi: seen });
    const Base = window.Worker;
    window.Worker = class extends Base {
      urls = new Map<number, string>();
      constructor(...args: ConstructorParameters<typeof Worker>) {
        super(...args);
        this.addEventListener(
          'message',
          ({ data }: MessageEvent<{ id?: number; status: number }>) => {
            if (!data?.id) return;
            seen.pending--;
            seen.last = Date.now();
            if (data.status >= 500) seen.failed.push(`${data.status} ${this.urls.get(data.id)}`);
          },
        );
      }
      override postMessage(data: { id?: number; url?: string }) {
        if (data?.id) {
          this.urls.set(data.id, `${location.pathname}: ${data.url}`);
          seen.pending++;
          seen.last = Date.now();
        }
        super.postMessage(data);
      }
    };
  });
  await page.goto('/');
  await expect(page.getByText('Matelas de sécurité').first()).toBeVisible({ timeout: 60_000 });
  const settled = () =>
    page.evaluate(() => {
      const { pending, last } = (
        window as unknown as { __demoApi: { pending: number; last: number } }
      ).__demoApi;
      return pending === 0 && Date.now() - last > 500;
    });
  for (const route of APP_ROUTES) {
    // In the page, so the worker and its database stay up between screens.
    await page.evaluate((to) => {
      history.pushState(null, '', to);
      dispatchEvent(new PopStateEvent('popstate'));
    }, route);
    await expect.poll(settled, { timeout: 20_000 }).toBe(true);
  }
  const failed = await page.evaluate(
    () => (window as unknown as { __demoApi: { failed: string[] } }).__demoApi.failed,
  );
  expect(failed).toEqual([]);
});

// A reload before the background write lands finds the tab's record but no database behind it.
test('rebuilds a tab whose record outlived its database', async ({ page }) => {
  test.skip(!served && !process.env.E2E_STATIC_DEMO, 'not the static demonstration build');
  test.setTimeout(120_000);
  await page.goto('/');
  await expect(page.getByText('Matelas de sécurité').first()).toBeVisible({ timeout: 60_000 });
  await page.evaluate(
    () =>
      new Promise<void>((resolve, reject) => {
        const open = indexedDB.open('badlen-demo');
        open.onsuccess = () => {
          const tabs = open.result.transaction('tabs', 'readwrite').objectStore('tabs');
          const read = tabs.get(sessionStorage.getItem('badlen-demo-tab')!);
          read.onsuccess = () => {
            const orphan = crypto.randomUUID();
            tabs.put(read.result, orphan).onsuccess = () => {
              sessionStorage.setItem('badlen-demo-tab', orphan);
              resolve();
            };
          };
          read.onerror = () => reject(read.error);
        };
      }),
  );
  await page.reload();
  await expect(page.getByText('Matelas de sécurité').first()).toBeVisible({ timeout: 60_000 });
});

// The hosted demo was once an ordinary build: a browser still holding its worker needs a script here to let it go.
test('answers /sw.js with a script that retires an old worker', async ({ request }) => {
  test.skip(!served && !process.env.E2E_STATIC_DEMO, 'not the static demonstration build');
  const res = await request.get('/sw.js');
  expect(res.headers()['content-type']).toContain('javascript');
  expect(await res.text()).toContain('registration.unregister()');
});
