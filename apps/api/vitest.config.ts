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
    // 121 test files each paying for their own module graph is where this suite's time
    // went, and nothing here asks for a fresh registry per file. Sharing one context
    // across a worker's files takes the run from 78 s to 21 s, and every second of that
    // comes out of the import phase: 41 s down to 4 s, some 340 ms a file. A file
    // importing nothing but vitest spends 19 ms there; adding `@nestjs/testing` alone
    // takes it to 235 ms.
    //
    // The price of sharing a registry is a module with mutable top-level state leaking
    // from one file to the next, so it was looked for rather than assumed: eleven runs,
    // eight of them in eight different shuffled orders, every one reporting the same
    // 1 587 tests under the same names with the same statuses as the isolated run, and
    // the ten `*.live.test.ts` files green against a real PostgreSQL. What holds that is
    // teardown hygiene this suite already had — no `vi.mock` anywhere in it, every
    // `stubGlobal` matched by an `unstubAllGlobals`, both `Logger.prototype` spies
    // restored — and it is what a new test file has to keep.
    //
    // The web suite is the counter-example and keeps its isolation: 58 of its files reach
    // for `vi.mock`, each mocking the API its own way, and re-measured here the same flag
    // there fails 27 files and 173 of its 1 411 tests.
    isolate: false,
  },
  plugins: [
    // Compile NestJS decorators / metadata for tests.
    swc.vite({ module: { type: 'es6' } }),
  ],
});
