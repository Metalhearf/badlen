import { defineConfig } from 'vitest/config';
import swc from 'unplugin-swc';

export default defineConfig({
  test: {
    globals: true,
    environment: 'node',
    include: ['src/**/*.test.ts'],
    // Runs before each test file is imported, which is the only moment early enough:
    // some modules validate the environment as they load. See vitest.setup.ts.
    setupFiles: ['./vitest.setup.ts'],
    root: './',
    // Every test file paying for its own module graph is where this suite's time went,
    // and nothing here asks for a fresh registry per file, so one context is shared
    // across a worker's files.
    //
    // The price of sharing a registry is a module with mutable top-level state leaking
    // from one file to the next. What holds that is teardown hygiene: no `vi.mock`
    // anywhere in this suite, every `stubGlobal` matched by an `unstubAllGlobals`, every
    // `Logger.prototype` spy restored -- and it is what a new test file has to keep.
    //
    // The web suite is the counter-example and keeps its isolation: its files reach for
    // `vi.mock`, each mocking the API its own way, and the same flag there fails them.
    isolate: false,
  },
  plugins: [
    // Compile NestJS decorators / metadata for tests.
    swc.vite({ module: { type: 'es6' } }),
  ],
});
