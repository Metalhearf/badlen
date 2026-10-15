// @vitest-environment node
// Nothing here renders; this reads the sources off disk.
import { describe, expect, it } from 'vitest';
import { readSource } from './sources';

/**
 * A docblock says nothing about itself: it describes whatever declaration follows
 * it, and nothing in the toolchain checks that the declaration is still the one it
 * was written for. Build, lint, typecheck and prettier all accept two blocks
 * stacked on top of each other, because a comment applies to what comes next and
 * both spellings are valid syntax.
 *
 * Slip a component in between and its docblock opens the wrong declaration without
 * one word of the sentence changing, which is why no grep on the claim's wording
 * finds it. That is how `AppLayout.tsx` came to open `DemoBadge()`, which takes no
 * props at all, with a paragraph explaining what `collapsed` and `onNavigate` do.
 *
 * So this holds the one paragraph whose subject was lost that way, against the signature
 * that really declares the two props it is about.
 *
 * The shape itself was swept for here as well, over every source, and that sweep is gone:
 * it read the files line by line and wanted the two blocks on adjacent lines, so one blank
 * line between them hid the pair, and seven pairs of the app were standing in exactly that
 * state while it reported none. What it does find is as often a section header, a
 * paragraph introducing the declarations under it, which is not a block that lost
 * anything. The distinction is the prose's meaning, and no scan reads that.
 */
describe('a docblock and the declaration it opens', () => {
  const src = readSource('components/AppLayout.tsx');

  it('keeps the navigation-list paragraph on the function that takes those props', () => {
    const anchor = 'The navigation list, shared by the desktop sidebar and the mobile drawer';
    expect(src).toContain(anchor);
    const after = src.slice(src.indexOf(anchor));
    const declaration = after.slice(after.indexOf('*/') + 2).trimStart();
    // The parameter list runs to the paren closing the one that opened it, not to the
    // first '}' in the way: both the destructuring and its type annotation are braces
    // inside that list.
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
