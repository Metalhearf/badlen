/// <reference types="vitest/config" />
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';
import { fileURLToPath } from 'node:url';
import { readFileSync } from 'node:fs';

/**
 * The version this build is of, read off the committed `VERSION` file at the root of the
 * repository, which is the one marker the whole product uses. The API serves the same
 * file's contents (apps/api/src/version/version.ts), so a page that has been open across
 * an update can tell that it has by comparing the two.
 *
 * This used to be `git rev-parse --short HEAD`, which is fine on a checkout and useless
 * everywhere the product is actually installed: `.dockerignore` keeps `.git` out of the
 * build context, so the call failed and every image ever built called itself `dev`. A
 * committed file works from a source archive too, where there is no history to ask.
 *
 * Read rather than guarded: a build with no `VERSION` beside it is a build whose About
 * screen would lie, and failing here is cheaper than shipping it.
 */
function appVersion(): string {
  const file = fileURLToPath(new URL('../../VERSION', import.meta.url));
  return readFileSync(file, 'utf8').trim();
}

export default defineConfig({
  define: {
    __APP_VERSION__: JSON.stringify(appVersion()),
  },
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'autoUpdate',
      manifest: {
        name: 'Badlen',
        short_name: 'Badlen',
        description: 'Gestion de patrimoine financier',
        theme_color: '#1b1b17',
        background_color: '#f6f4ef',
        display: 'standalone',
        start_url: '/',
        icons: [
          { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: '/icon-512.png', sizes: '512x512', type: 'image/png' },
          {
            src: '/icon-maskable-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
      },
    }),
  ],
  build: {
    rollupOptions: {
      output: {
        // Split large, stable dependencies into their own cacheable chunks so
        // the initial bundle stays small and vendor code is not re-downloaded
        // on every app deploy. Vite 8 bundles with rolldown, which takes the
        // groups below rather than a name-to-packages record; `manualChunks`
        // still exists but is deprecated, and it only accepts a function.
        codeSplitting: {
          groups: [
            // ORDER MATTERS, and it is the whole point of this list. A package
            // reached by two groups goes to the group that comes first, and every
            // chunk that then needs it inherits a static import on the whole
            // chunk it landed in. With `recharts` first, three packages shared
            // with the always-loaded shell — `clsx`, `use-sync-external-store`
            // (react-query's shim, which recharts reaches through react-redux)
            // and `react-dom` (the app loads `react-dom/client`, recharts loads
            // `react-dom`) — were filed inside the recharts chunk, so the entry
            // and the react chunk imported those 450 kB of charts statically and
            // the browser preloaded them before the sign-in screen could paint.
            // Charts are lazy per route; keep `recharts` last so it stays lazy.
            // No group for the locales, and that is deliberate. Each language is a
            // dynamic import of `i18n/locales/<lng>/index.ts`, which pulls its own
            // namespace files in statically, so it is already one chunk named after
            // its directory. Naming a group for it split the entry module away from
            // the JSON it imports, and the browser then fetched a 100-byte module
            // only to learn which chunk to fetch next: one round trip became two.
            {
              name: 'shared-vendor',
              test: /node_modules[\\/](clsx|use-sync-external-store)[\\/]/,
            },
            { name: 'react', test: /node_modules[\\/]react(-dom|-router)?[\\/]/ },
            { name: 'query', test: /node_modules[\\/]@tanstack[\\/]react-query[\\/]/ },
            { name: 'recharts', test: /node_modules[\\/]recharts[\\/]/ },
          ],
        },
      },
    },
  },
  resolve: {
    alias: {
      // Consume the shared package's TS source directly for instant HMR.
      '@badlen/shared': fileURLToPath(
        new URL('../../packages/shared/src/index.ts', import.meta.url),
      ),
    },
  },
  server: {
    // Both are overridable so a second instance (parallel work, screenshot
    // captures) can run without colliding with the default dev pair.
    port: Number(process.env.WEB_PORT ?? 5173),
    proxy: {
      '/api': {
        target: process.env.API_TARGET ?? 'http://localhost:3001',
        changeOrigin: true,
      },
    },
  },
  test: {
    globals: true,
    // A fresh jsdom is built per test file, and it is not cheap: measured at 1.65 s a
    // file on a busy machine, against 0.15 ms for `node`. On a full run that was 106 s
    // in `environment` against 40 s actually spent in tests, so more than half the wall
    // clock of the gate went to building browsers for files that never open one.
    //
    // jsdom stays the default, so a file that renders anything gets a DOM without
    // having to ask. The files that need no DOM say so at their own top with
    // `@vitest-environment node`, which wins over this line: the ones that opt out are
    // arithmetic, formatting and translation parity, and each states it where a reader
    // of that file will see it. A glob here would have been shorter, but
    // `environmentMatchGlobs` was removed in vitest 4 and it silently gave every file
    // the default instead of erroring, so it is not a thing to reach for.
    environment: 'jsdom',
    include: ['src/**/*.test.{ts,tsx}'],
  },
});
