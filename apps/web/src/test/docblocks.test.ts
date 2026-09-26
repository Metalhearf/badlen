// @vitest-environment node
// Nothing here renders; this reads the sources off disk.
import { describe, expect, it } from 'vitest';
import { readSource, WEB_SRC, tree } from './sources';

/**
 * A docblock says nothing about itself: it describes whatever declaration follows
 * it, and nothing in the toolchain checks that the declaration is still the one it
 * was written for. Build, lint, typecheck and prettier all accept two blocks
 * stacked on top of each other, because a comment applies to what comes next and
 * both spellings are valid syntax.
 *
 * That is how `AppLayout.tsx` came to open `DemoBadge()`, which takes no props at
 * all, with a paragraph explaining what `collapsed` and `onNavigate` do: commit
 * 0e63d4c inserted the badge between `NavList`'s docblock and `NavList`. Not one
 * word of the sentence changed. Its subject walked away from underneath it, which
 * is why no grep on the claim's wording would ever have found it.
 *
 * So the shape is what gets swept for here, rather than the claim: a block that
 * closes on one line while another opens on the next has lost its declaration to
 * whatever was slipped in between, unless it is one of the pairs named below.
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

  it('leaves no docblock stacked on another one in the browser sources', () => {
    const sources = tree(WEB_SRC, (file) => /\.tsx?$/.test(file));

    const stacked: string[] = [];
    for (const { path, text } of sources) {
      const lines = text.split('\n');
      for (let i = 0; i + 1 < lines.length; i++) {
        // A block closes on this line and the next one opens another. The one-line form
        // `/** … */` closes on the line it opens, so both ends are tested here rather
        // than looking for a bare `*/`, which would miss half the pairs.
        if (!lines[i]!.trim().endsWith('*/')) continue;
        if (!lines[i + 1]!.trim().startsWith('/**')) continue;
        let open = i;
        while (open >= 0 && !lines[open]!.trim().startsWith('/**')) open--;
        if (open < 0) continue;
        // The pair is named by the declaration it now sits on rather than by its line
        // number. That declaration is the sweep's own subject — the defect is a block whose
        // declaration walked away from underneath it — so the name expires the day the pair
        // is folded into one block, the declaration is renamed, or something else is slipped
        // in between the two blocks, and it does not move for a line inserted anywhere above.
        let close = i + 1;
        while (close < lines.length && !lines[close]!.trim().endsWith('*/')) close++;
        let decl = close + 1;
        while (decl < lines.length && lines[decl]!.trim() === '') decl++;
        const under = lines[decl]?.trim() ?? '(rien ne suit)';
        stacked.push(`${path.slice(path.lastIndexOf('/src/') + 1)}  ${under}`);
      }
    }
    // One pair is deliberate and stays: `TierRing.tsx` explains why the tier marks are
    // not podium medals, then tags the same constant with the one-line `@contract` knip
    // exempts it by. Named rather than exempted by pattern, so a second pair claiming
    // the same excuse still has to be looked at, and so this list goes red the day
    // somebody folds that one into a single block.
    expect(stacked).toEqual([
      "src/components/progress/TierRing.tsx  export const TIER_MARKS = ['🌱', '🌿', '🌳', '🏆'] as const;",
    ]);
  });
});
