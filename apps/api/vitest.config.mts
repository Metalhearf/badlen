import { defineConfig } from 'vitest/config';
import swc from 'unplugin-swc';

export default defineConfig({
  test: {
    globals: true,
    environment: 'node',
    include: ['src/**/*.test.ts'],
    // Runs before each test file is imported: some modules validate the environment as
    // they load.
    setupFiles: ['./vitest.setup.ts'],
    globalSetup: ['./vitest.global-setup.ts'],
    root: './',
    // One module registry per worker. What keeps it safe: no `vi.mock` in this suite,
    // every `stubGlobal` matched by an `unstubAllGlobals`, every spy restored. A double,
    // if ever needed, goes in the setup file for every file (see apps/web/vitest.setup.ts).
    isolate: false,
    // Every suite writes and reads a real PostgreSQL in process (src/common/test-db.ts). A
    // test that seeds a whole portfolio takes two seconds alone, and the gate runs it beside
    // the web suite, three times slower on a two-core machine than 5 s allows.
    testTimeout: 20_000,
  },
  plugins: [swc.vite({ module: { type: 'es6' } })],
});
