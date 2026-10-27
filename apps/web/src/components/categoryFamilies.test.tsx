import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { FAMILY_ICON } from './icons';
import { SECTIONS } from './navigation';
import { FAMILY_COLOR } from '../lib/categoryTree';
import { WEB_SRC } from '../test/sources';
import { contrast, PALETTES, resolveColour, tintOver } from '../test/paletteContrast';

afterEach(cleanup);

/** What an icon draws, as in `categoryIcons.test.tsx`. */
function drawing(Icon: (typeof FAMILY_ICON)[string]) {
  const { container } = render(<Icon />);
  return container.querySelector('svg')!.innerHTML;
}

describe('the drawing and hue of a category family', () => {
  it('covers every family the default tree hands out, and only those', () => {
    const taxonomy = readFileSync(
      join(WEB_SRC, '../../api/src/categories/default-taxonomy.ts'),
      'utf8',
    );
    const families = [...taxonomy.matchAll(/^ {4}key: '([^']+)',$/gm)].map((m) => m[1]!).sort();
    expect(families.length).toBeGreaterThan(15);
    expect(Object.keys(FAMILY_ICON).sort()).toEqual(families);
    expect(Object.keys(FAMILY_COLOR).sort()).toEqual(families);
  });

  it('gives every family a drawing of its own, and none the sidebar draws', () => {
    const sidebar = new Set(SECTIONS.flatMap((s) => s.items).map((e) => drawing(e.icon)));
    const seen = new Set<string>();
    for (const [key, Icon] of Object.entries(FAMILY_ICON)) {
      const svg = drawing(Icon);
      expect(seen.has(svg), `${key} repeats a drawing`).toBe(false);
      expect(sidebar.has(svg), `${key} draws a sidebar entry`).toBe(false);
      seen.add(svg);
    }
  });

  it('draws the icon in ink, which clears 3:1 over the wash of every hue on every palette', () => {
    // The hue itself as the icon fell to 1.6:1 on solarized dark (`CategorySelect`'s FamilyMark).
    const failures = PALETTES.flatMap((p) =>
      [...new Set(Object.values(FAMILY_COLOR))].flatMap((hue) =>
        ['--surface', '--surface-2'].flatMap((ground) => {
          const wash = tintOver(resolveColour(p.tokens, hue)!, 0.14, p.tokens[ground]!);
          const ratio = contrast(p.tokens['--ink-soft']!, wash);
          return ratio < 3 ? [`${p.name} ${hue} on ${ground}: ${ratio.toFixed(2)}`] : [];
        }),
      ),
    );
    expect(failures).toEqual([]);
  });
});
