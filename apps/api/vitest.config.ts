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
  },
  plugins: [
    // Compile NestJS decorators / metadata for tests.
    swc.vite({ module: { type: 'es6' } }),
  ],
});
