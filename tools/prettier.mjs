#!/usr/bin/env node
// Prettier on the files git counts as the project: unlike prettier's own walk, git honours .git/info/exclude.
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';

const EXTENSIONS = /\.(ts|tsx|js|mjs|mts|json|md|yaml|yml)$/;
const files = execFileSync(
  'git',
  ['ls-files', '-z', '--cached', '--others', '--exclude-standard'],
  {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  },
)
  .split('\0')
  .filter((f) => EXTENSIONS.test(f));
const bin = createRequire(import.meta.url).resolve('prettier/bin/prettier.cjs');
const mode = process.argv.includes('--check') ? '--check' : '--write';
let failed = false;
// Batched to stay under the Windows command-line length limit.
for (let i = 0; i < files.length; i += 500) {
  try {
    execFileSync(process.execPath, [bin, mode, '--log-level', 'warn', ...files.slice(i, i + 500)], {
      stdio: 'inherit',
    });
  } catch {
    failed = true;
  }
}
process.exit(failed ? 1 : 0);
