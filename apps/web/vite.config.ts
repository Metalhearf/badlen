/// <reference types="vitest/config" />
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';
import { fileURLToPath } from 'node:url';
import { readFileSync } from 'node:fs';

/**
 * The version this build is of, read off the committed `VERSION` file at the root of the
 * repository. The API serves the same file's contents, so a page open across an update can
 * tell by comparing the two.
 *
 * Not `git rev-parse --short HEAD`: `.dockerignore` keeps `.git` out of the build context,
 * so the call fails and the image calls itself `dev`. A committed file works from a source
 * archive too, where there is no history to ask.
 *
 * Read rather than guarded: a build with no `VERSION` beside it is one whose About screen
 * would lie, and failing here is cheaper than shipping it.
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
            // ORDER MATTERS, and it is the whole point of this list. A package reached
            // by two groups goes to the group that comes first, and every chunk that then
            // needs it inherits a static import on the whole chunk it landed in: with
            // `recharts` first, the packages it shares with the always-loaded shell land
            // inside the charts chunk and the browser preloads it before the sign-in
            // screen can paint. Charts are lazy per route; keep `recharts` last.
            //
            // No group for the locales, deliberately. Each language is a dynamic import of
            // a directory that pulls its namespace files in statically, so it is already
            // one chunk; naming a group for it splits the entry module away from the JSON
            // it imports, and one round trip becomes two.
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
    // A fresh jsdom is built per test file and it is not cheap, so a run spends more wall
    // clock building browsers for files that never open one than it spends in the tests
    // themselves.
    //
    // jsdom stays the default, so a file that renders anything gets a DOM without asking.
    // The files that need no DOM say so at their own top with `@vitest-environment node`,
    // which wins over this line. A glob would have been shorter, but
    // `environmentMatchGlobs` was removed in vitest 4 and silently gave every file the
    // default instead of erroring.
    environment: 'jsdom',
    include: ['src/**/*.test.{ts,tsx}'],
    // Puts the shared doubles back to their starting state before each test.
    setupFiles: ['./vitest.setup.ts'],
  },
});
