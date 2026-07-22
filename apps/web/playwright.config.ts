import { defineConfig } from '@playwright/test';

// End-to-end tests run against the running dev stack (web on 5173, which proxies
// /api to the API on 3001, backed by Postgres). Start them with
// `docker compose -f docker-compose.dev.yml up -d` then `pnpm dev` before
// `pnpm --filter @badlen/web test:e2e`. We reuse an already-running web server
// and drive the system Chromium so no browser download is needed.
const CHROMIUM = process.env.CHROMIUM_PATH ?? '/usr/bin/chromium';

export default defineConfig({
  testDir: './e2e',
  timeout: 30_000,
  expect: { timeout: 7_000 },
  fullyParallel: false,
  retries: 0,
  reporter: [['list']],
  use: {
    baseURL: 'http://localhost:5173',
    trace: 'retain-on-failure',
    launchOptions: { executablePath: CHROMIUM },
  },
  webServer: {
    command: 'pnpm --filter @badlen/web dev',
    url: 'http://localhost:5173',
    reuseExistingServer: true,
    timeout: 60_000,
  },
  projects: [{ name: 'chromium', use: { viewport: { width: 1366, height: 900 } } }],
});
