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
    // and nothing here asks for a fresh registry per file. Sharing one context across a
    // worker's files takes most of the import phase out of the run.
    //
    // The price is a module with mutable top-level state leaking from one file to the
    // next, and what holds it is teardown hygiene this suite already has: no `vi.mock`
    // anywhere in it, every `stubGlobal` matched by an `unstubAllGlobals`, every spy
    // restored. That is what a new test file has to keep.
    //
    // The web suite is the counter-example and keeps its isolation: most of its files
    // reach for `vi.mock`, each mocking the API its own way.
    isolate: false,
  },
  plugins: [
    // Compile NestJS decorators / metadata for tests.
    swc.vite({ module: { type: 'es6' } }),
  ],
});
