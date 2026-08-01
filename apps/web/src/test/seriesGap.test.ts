// @vitest-environment node
// Nothing here renders, so nothing here needs a browser. Building one costs about a
// second and a half per file on a busy machine and buys this file nothing.
import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * A payload field that nobody renders is a field that does not exist.
 *
 * The API now says which points of a drawn history were taken while a line had no
 * price (`seriesGap`). Reading it into a response type costs nothing and proves
 * nothing: the failure this guards against is the one already met on this codebase,
 * a field arriving for a night and quietly dropped because the page never showed it.
 * So every file that names `seriesGap` has to hand it to `SeriesGapNote`.
 */
function sourcesNaming(token: string): string[] {
  const root = join(__dirname, '..');
  const found: string[] = [];
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name !== 'node_modules') walk(full);
      } else if (/\.tsx?$/.test(entry.name) && !entry.name.includes('.test.')) {
        if (readFileSync(full, 'utf8').includes(token)) found.push(full.slice(root.length + 1));
      }
    }
  };
  walk(root);
  return found.sort();
}

/** Only a rendering surface can be asked to render: a `.ts` module holding the
 * response type has no JSX, and the page that imports it is watched instead. */
const renderingSurfaces = () => sourcesNaming('seriesGap').filter((f) => f.endsWith('.tsx'));

describe('the curves that receive a series gap show it', () => {
  it('finds the surfaces it claims to watch', () => {
    // A scanner that matches nothing would pass the assertion below in silence.
    // Three curves rest on stored points: the dashboard, evolution, performance.
    expect(renderingSurfaces().length).toBeGreaterThanOrEqual(3);
  });

  it('renders the note wherever the field is read', () => {
    const owner = 'components/PriceFreshness.tsx';
    for (const file of renderingSurfaces()) {
      if (file === owner) continue;
      const source = readFileSync(join(__dirname, '..', file), 'utf8');
      // The type declaration alone is not evidence: the note has to be rendered,
      // or the field has to be handed to something that renders it.
      expect(/<SeriesGapNote|gap=\{/.test(source), file).toBe(true);
    }
  });
});

/**
 * Same rule for the block that says the dated lots do not cover the invested lines.
 * It is the reason half the tiles of the performance page read a dash, so a page
 * that takes the field and shows nothing leaves the reader with unexplained blanks.
 */
const coverageSurfaces = () => sourcesNaming('lotCoverage').filter((f) => f.endsWith('.tsx'));

describe('the pages that receive a lot coverage show it', () => {
  it('finds the surfaces it claims to watch', () => {
    expect(coverageSurfaces().length).toBeGreaterThanOrEqual(1);
  });

  it('renders the note wherever the field is read', () => {
    const owner = 'components/LotCoverageNote.tsx';
    for (const file of coverageSurfaces()) {
      if (file === owner) continue;
      const source = readFileSync(join(__dirname, '..', file), 'utf8');
      expect(/<LotCoverageNote|coverage=\{/.test(source), file).toBe(true);
    }
  });
});

/**
 * Same rule for the block that says a stretch of the drawn history was never really
 * held: rebuilt at the price of the day and, for want of a dated lot, at the quantity
 * held today. It is the reservation that qualifies the left end of every curve and
 * the change pill measured from it, so a page that takes the field and shows nothing
 * leaves the reader with a wealth history they never had.
 */
const assumptionSurfaces = () =>
  sourcesNaming('seriesAssumption').filter((f) => f.endsWith('.tsx'));

describe('the curves that receive a series assumption show it', () => {
  it('finds the surfaces it claims to watch', () => {
    // The dashboard curve, the evolution curve, and the euro heatmap of performance.
    expect(assumptionSurfaces().length).toBeGreaterThanOrEqual(3);
  });

  it('renders the note wherever the field is read', () => {
    const owner = 'components/SeriesAssumptionNote.tsx';
    for (const file of assumptionSurfaces()) {
      if (file === owner) continue;
      const source = readFileSync(join(__dirname, '..', file), 'utf8');
      // The tag itself, not merely the field handed one level down: the looser rule
      // used for `seriesGap` above is satisfied by a page that passes the block to
      // its own sub-component and drops it there, which is the very failure this
      // file exists for. All three surfaces render the note themselves today.
      expect(source.includes('<SeriesAssumptionNote'), file).toBe(true);
    }
  });
});
