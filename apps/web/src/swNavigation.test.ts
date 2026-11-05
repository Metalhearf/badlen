// @vitest-environment node
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// The service worker answers every navigation with the app shell unless told otherwise,
// so a top-level visit to the letter or to the bank's return showed the app instead.
describe('what the service worker leaves to the network', () => {
  const config = readFileSync(new URL('../vite.config.ts', import.meta.url), 'utf8');
  const denied = /navigateFallbackDenylist: \[\/(.+)\/\]/.exec(config)?.[1];

  it('leaves every API address to the API, and keeps the shell for the pages', () => {
    expect(denied).toBeDefined();
    const deny = new RegExp(denied!.replaceAll('\\/', '/'));
    expect(deny.test('/api/hand-over/letter')).toBe(true);
    expect(deny.test('/api/bank-sync/return')).toBe(true);
    expect(deny.test('/comptes')).toBe(false);
    expect(deny.test('/apiculture')).toBe(false);
  });
});
