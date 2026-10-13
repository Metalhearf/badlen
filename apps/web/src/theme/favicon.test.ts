import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

// Resolved from the web package root, which is vitest's working directory here.
const read = (path: string) => readFileSync(resolve(path), 'utf8');
const FAVICON = read('public/favicon.svg');

/** A token as the default palette declares it, from the block that owns the appearance. */
function token(block: string, name: string): string {
  const body = read('src/index.css').split(block)[1] ?? '';
  const value = body
    .slice(0, body.indexOf('}'))
    .match(new RegExp(`--${name}:\\s*(#[0-9a-f]{6})`))?.[1];
  expect(value, `no --${name} under ${block}`).toBeTruthy();
  return value!;
}

describe('the browser tab mark', () => {
  it('paints its dark appearance in the palette the product is dark in', () => {
    const night = "[data-theme='dark'] {";
    expect(FAVICON).toContain(
      `@media(prefers-color-scheme:dark){rect{fill:${token(night, 'brand')}}path{fill:${token(night, 'paper')}}}`,
    );
  });

  it('keeps the square it shipped with for a browser that reads no CSS in an icon', () => {
    // Firefox and WebKit are those browsers, measured. A presentation attribute is what
    // they fall back to, so these two are the mark for most readers and may not move.
    expect(FAVICON).toContain('<rect width="100" height="100" rx="22" fill="#005bc2"/>');
    expect(FAVICON).toContain('fill="#f6f4ef"');
  });

  it('is the same file the documentation site serves, and not the one its header draws', () => {
    expect(read('../../docs/public/favicon.svg')).toBe(FAVICON);
    expect(read('../../docs/src/assets/logo.svg')).not.toContain('<style>');
  });
});
