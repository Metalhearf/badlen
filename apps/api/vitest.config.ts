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
    // The web suite shares its registry too, since 26 September 2026. It was the
    // counter-example for a while: 69 of its files reached for `vi.mock`, each replacing
    // the same handful of modules its own way, and the flag alone failed 30 of them. The
    // way out was one double per module, installed for every file rather than by each
    // file (apps/web/vitest.setup.ts), and that is the shape to copy if this suite ever
    // needs a double of its own.
    isolate: false,
  },
  plugins: [
    // Compile NestJS decorators / metadata for tests.
    swc.vite({ module: { type: 'es6' } }),
  ],
});
