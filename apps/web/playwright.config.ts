import { defineConfig } from '@playwright/test';

// End-to-end tests run against the running dev stack (web on WEB_PORT, which
// proxies /api to the API on API_TARGET, backed by Postgres). Start them with
// `docker compose -f docker-compose.dev.yml up -d` then `pnpm dev` before
// `pnpm --filter @badlen/web test:e2e`. We reuse an already-running web server
// and drive the system Chromium so no browser download is needed.
const CHROMIUM = process.env.CHROMIUM_PATH ?? '/usr/bin/chromium';

// The dev server reads WEB_PORT (see vite.config.ts), so the suite follows it
// rather than pinning the default pair: a second instance on another port is
// testable without stopping the first. E2E_BASE_URL overrides the whole origin
// for the rarer case of a stack that is not on localhost.
const WEB_PORT = process.env.WEB_PORT ?? '5173';
export const BASE_URL = process.env.E2E_BASE_URL ?? `http://localhost:${WEB_PORT}`;

export default defineConfig({
  testDir: './e2e',
  timeout: 30_000,
  expect: { timeout: 7_000 },
  fullyParallel: false,
  retries: 0,
  reporter: [['list']],
  use: {
    baseURL: BASE_URL,
    locale: 'fr-FR',
    trace: 'retain-on-failure',
    launchOptions: { executablePath: CHROMIUM },
  },
  webServer: {
    command: 'pnpm --filter @badlen/web dev',
    url: BASE_URL,
    reuseExistingServer: true,
    timeout: 60_000,
  },
  projects: [{ name: 'chromium', use: { viewport: { width: 1366, height: 900 } } }],
});
