import { copyFile, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { cspHashes } from './cspHashes';

let dir: string;
afterEach(() => rm(dir, { recursive: true, force: true }));

/** The built `_headers` after the hook ran over one page, and the script-src it ends with. */
async function scriptSrcAfterBuild(page: string): Promise<string> {
  dir = await mkdtemp(join(tmpdir(), 'csp-hashes-'));
  await copyFile(join(__dirname, '..', '..', 'site', 'public', '_headers'), join(dir, '_headers'));
  await writeFile(join(dir, 'index.html'), page);
  const done = cspHashes().hooks['astro:build:done'] as (options: object) => Promise<void>;
  await done({ dir: pathToFileURL(`${dir}/`), logger: { info: () => {} } });
  const headers = await readFile(join(dir, '_headers'), 'utf8');
  return /^\s*Content-Security-Policy:.*?(script-src [^;]*)/m.exec(headers)![1]!;
}

describe('the inline script hashes', () => {
  // Code scanning: a script tag in upper case, or an end tag the browser accepts with a
  // space in it, would be left out of the policy and the browser would refuse to run it.
  it('cover every script the browser runs, however its tags are written', async () => {
    const page = [
      '<!doctype html><html><head>',
      "<SCRIPT>document.documentElement.dataset.theme = 'dark';</SCRIPT>",
      '<script type="module">import(\'/_astro/menu.js\');</script >',
      '<SCRIPT SRC="https://umami.metalhearf.fr/script.js" defer></SCRIPT>',
      '</head><body></body></html>',
    ].join('\n');

    expect(await scriptSrcAfterBuild(page)).toBe(
      "script-src 'self' https://umami.metalhearf.fr " +
        "'sha256-1v0msCCbG4IvGXU8iselFblAbuzJQLYaVtjYqAuM824=' " +
        "'sha256-DHbFh4o+L8meQM6JMbt/D2AhqsPiSksdB2N5Ub9s4aI='",
    );
  });
});
