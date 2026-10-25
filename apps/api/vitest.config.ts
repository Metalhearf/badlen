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
    root: './',
    // One module registry per worker. What keeps it safe: no `vi.mock` in this suite,
    // every `stubGlobal` matched by an `unstubAllGlobals`, every spy restored. A double,
    // if ever needed, goes in the setup file for every file (see apps/web/vitest.setup.ts).
    isolate: false,
  },
  plugins: [swc.vite({ module: { type: 'es6' } })],
});
