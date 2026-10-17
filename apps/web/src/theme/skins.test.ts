import { describe, expect, it } from 'vitest';
import { readSource } from '../test/sources';
import { DEFAULT_SKIN } from './skins';

/**
 * The default palette is no longer a line of its own: it is the first entry of `SKINS`,
 * so the order a reader sees in Settings and the palette they get when they have chosen
 * none are one declaration rather than two free to diverge.
 *
 * What that leaves is the one copy of the id outside TypeScript, in the stylesheet, which
 * reordering the list is now enough to invalidate.
 */
describe('the default palette', () => {
  it('is the one index.css paints the first frame in', () => {
    // A palette the stylesheet disagrees with is the one drawn until React writes
    // `data-skin` on the document.
    expect(readSource('index.css')).toContain(`:root,\n[data-skin='${DEFAULT_SKIN}'] {`);
  });
});
