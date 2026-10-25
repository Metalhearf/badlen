// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { readSource } from './sources';

/**
 * A docblock describes whatever declaration follows it, and no tool checks that it still
 * is the one it was written for: that is how `AppLayout.tsx` came to open `DemoBadge()`
 * with a paragraph about `collapsed` and `onNavigate`. This holds that paragraph to the
 * signature declaring them. A sweep for the shape is not possible: telling a lost block
 * from a section header is a matter of meaning.
 */
describe('a docblock and the declaration it opens', () => {
  const src = readSource('components/AppLayout.tsx');

  it('keeps the navigation-list paragraph on the function that takes those props', () => {
    const anchor = 'The navigation list, shared by the desktop sidebar and the mobile drawer';
    expect(src).toContain(anchor);
    const after = src.slice(src.indexOf(anchor));
    const declaration = after.slice(after.indexOf('*/') + 2).trimStart();
    // To the paren closing the one that opened: the destructuring and its type are braces.
    let depth = 0;
    let end = declaration.indexOf('(');
    while (end < declaration.length) {
      if (declaration[end] === '(') depth++;
      if (declaration[end] === ')' && --depth === 0) break;
      end++;
    }
    const signature = declaration.slice(0, end + 1);
    expect(signature).toMatch(/\bfunction NavList\s*\(/);
    expect(signature).toMatch(/\bcollapsed\b/);
    expect(signature).toMatch(/\bonNavigate\b/);
  });
});
