/// <reference types="vitest/config" />
import { defineConfig } from 'vitest/config';
import type { Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';
import { fileURLToPath } from 'node:url';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { brotliCompressSync, constants as zlibConstants } from 'node:zlib';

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

/**
 * Retires a service worker left over from a production build served on this same origin.
 *
 * The dev server has no worker of its own, but it answers `/sw.js` with the SPA fallback:
 * HTML, which the browser refuses as a worker script, so the old worker never updates and
 * goes on serving its precached build while the dev server has the next one. Answering
 * with a real script that unregisters itself is what lets the browser replace it.
 */
function retireStaleServiceWorker(): Plugin {
  const script = `self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    await Promise.all((await caches.keys()).map((key) => caches.delete(key)));
    await self.registration.unregister();
    for (const client of await self.clients.matchAll({ type: 'window' })) client.navigate(client.url);
  })());
});
`;
  return {
    name: 'badlen:retire-stale-service-worker',
    // The static demo's host once served a build with a worker, and answers /sw.js with HTML too.
    apply: (_config, { command }) => command === 'serve' || Boolean(process.env.VITE_STATIC_DEMO),
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'sw.js', source: script });
    },
    configureServer(server) {
      server.middlewares.use('/sw.js', (_req, res) => {
        res.setHeader('Content-Type', 'text/javascript');
        res.setHeader('Cache-Control', 'no-store');
        res.end(script);
      });
    },
  };
}

/**
 * Writes a Brotli copy beside each hashed script and stylesheet, for the API to serve
 * (apps/api/src/static/spa.ts). At quality 11, 12 % under gzip on the first screen; that
 * quality costs a second of CPU for the entry alone, so it is paid here and not per request.
 */
const SOURCE = /[\\/]apps[\\/]web[\\/]src[\\/]/;
const RECHARTS = /node_modules[\\/]recharts[\\/]/;

/**
 * The modules of the app that several chunks share and that reach no chart, for one chunk
 * named `common`. Left to the bundler, each shared module is a chunk of its own: a first
 * visit fetched 52 scripts, over HTTP/1.1 six at a time, about nine round trips before the
 * first screen.
 *
 * Without charts because a shared module that imports `recharts` would pull the 115 kB
 * chart library into the sign-in screen (see the order note on the groups below). The
 * graph is read as the files are parsed, and the groups ask only once it is complete.
 */
function commonChunk() {
  const imports = new Map<string, readonly string[]>();
  const reaches = new Map<string, boolean>();
  const reachesCharts = (id: string): boolean => {
    const known = reaches.get(id);
    if (known !== undefined) return known;
    // Set before the walk, so an import cycle ends instead of recursing.
    reaches.set(id, false);
    const found = RECHARTS.test(id) || (imports.get(id) ?? []).some(reachesCharts);
    reaches.set(id, found);
    return found;
  };
  return {
    plugin: {
      name: 'badlen:common-chunk',
      moduleParsed(info) {
        imports.set(info.id, info.importedIds);
      },
    } satisfies Plugin,
    test: (id: string) => SOURCE.test(id) && !reachesCharts(id),
  };
}

const common = commonChunk();

/** The licences of the packages and fonts this build carries, from the one committed file. */
function thirdPartyLicenses(): Plugin {
  return {
    name: 'badlen:third-party-licenses',
    generateBundle() {
      const source = readFileSync(
        fileURLToPath(new URL('../../packages/brand/THIRD_PARTY_LICENSES.txt', import.meta.url)),
      );
      this.emitFile({ type: 'asset', fileName: 'THIRD_PARTY_LICENSES.txt', source });
    },
  };
}

function precompressAssets(): Plugin {
  return {
    name: 'badlen:precompress-assets',
    apply: 'build',
    writeBundle(options, bundle) {
      for (const fileName of Object.keys(bundle)) {
        if (!/^assets\/.+\.(js|css)$/.test(fileName)) continue;
        const file = join(options.dir!, fileName);
        writeFileSync(
          `${file}.br`,
          brotliCompressSync(readFileSync(file), {
            params: { [zlibConstants.BROTLI_PARAM_QUALITY]: 11 },
          }),
        );
      }
    },
  };
}

/**
 * The chunks the service worker caches on first use: each language, the course, and the
 * passphrase scorer's dictionaries, which only the export screen asks for.
 */
const RUNTIME_CHUNKS = ['fr', 'en', 'course', 'learn', 'zxcvbn'];
const RUNTIME_CHUNK = new RegExp(`/assets/(${RUNTIME_CHUNKS.join('|')})-[\\w-]+\\.js$`);

/** Shared by every file: see `isolate` below for what that now means. */
const suite = {
  globals: true,
  // A fresh jsdom is built per environment and it is not cheap, so a run spends more wall
  // clock building browsers for files that never open one than it spends in the tests
  // themselves.
  //
  // jsdom stays the default, so a file that renders anything gets a DOM without asking.
  // The files that need no DOM say so at their own top with `@vitest-environment node`,
  // which wins over this line. A glob would have been shorter, but
  // `environmentMatchGlobs` was removed in vitest 4 and silently gave every file the
  // default instead of erroring.
  environment: 'jsdom' as const,
  // Installs the shared doubles and undoes, between tests, what a module keeps for
  // itself. Read it before adding a test file.
  setupFiles: ['./vitest.setup.ts'],
};

export default defineConfig({
  define: {
    __APP_VERSION__: JSON.stringify(appVersion()),
  },
  plugins: [
    react(),
    tailwindcss(),
    retireStaleServiceWorker(),
    common.plugin,
    thirdPartyLicenses(),
    // The static demonstration (`pnpm build:demo`) answers /api inside the tab and its host
    // compresses for itself: neither an offline worker nor the Brotli copies have a use there.
    !process.env.VITE_STATIC_DEMO && precompressAssets(),
    VitePWA({
      disable: Boolean(process.env.VITE_STATIC_DEMO),
      registerType: 'autoUpdate',
      workbox: {
        // Both languages and both courses were 230 kB gz downloaded on the first visit, for
        // text a reader mostly never opens. They are cached on first use instead, and
        // main.tsx hands over what the first visit fetched before the worker was there.
        globIgnores: [
          '**/node_modules/**/*',
          ...RUNTIME_CHUNKS.map((name) => `assets/${name}-*.js`),
        ],
        // A top-level visit to the API (the letter's tab, the bank's return) is the API's to answer.
        navigateFallbackDenylist: [/^\/api\//],
        runtimeCaching: [
          {
            urlPattern: RUNTIME_CHUNK,
            // Hashed names never change content, so the network is not asked twice.
            handler: 'CacheFirst',
            options: { cacheName: 'badlen-text', expiration: { maxEntries: 12 } },
          },
        ],
      },
      manifest: {
        name: 'Badlen',
        short_name: 'Badlen',
        description: 'Gestion de patrimoine financier',
        theme_color: '#1a1b26',
        background_color: '#e1e2e7',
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
            { name: 'common', test: common.test, minShareCount: 3 },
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
    ...suite,
    include: ['src/**/*.test.{ts,tsx}', 'scripts/**/*.test.mjs'],
    // 148 test files each paying for their own jsdom and their own module graph is
    // where this suite's time went, measured over 22 full runs: 146 s building
    // environments and 52 s importing, against 89 s actually spent testing. Sharing
    // both across a worker's files takes the run from 472 s to 190 s under the
    // contention the gate is normally run in, and what it gives back is the two
    // phases that were never about the tests.
    //
    // The price is a module's own state reaching the next file, and this suite had
    // eighty-two places where that mattered: sixty-nine files replaced a module,
    // each its own way, and the first file served would have imposed its version on
    // everyone after it. They are one double per module now, registered for every
    // file and put back between tests (src/test/doubles), and the rest, the chart
    // box, the body, the query cache, the stored preferences, the language, is
    // undone in vitest.setup.ts, which also holds the next test until every act()
    // has resolved: React's act scope is one per worker too. What holds that is not a green run: the suite is
    // played in shuffled file orders and every file is played alone, and both have
    // to agree with this one.
    //
    // What a new test file has to keep: configure a double from a `beforeEach`,
    // never from a `beforeAll` or from module scope; put back any global it patches;
    // and if it needs a fresh module graph, ask for one with `reloadModuleGraph()`
    // rather than `vi.resetModules()`, which does not re-run a mock factory.
    isolate: false,
  },
});
