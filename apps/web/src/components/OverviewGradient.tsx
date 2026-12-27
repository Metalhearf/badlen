import { useState } from 'react';
import { createPortal } from 'react-dom';
import { useGradient } from '../lib/preferences';
import { paletteStops } from '../lib/paletteStops';
import { BrandGradient } from './BrandGradient';
import { useInGhost } from './ghost/GhostPage';

/**
 * The reader's gradient, behind the overview's cards and nowhere else: on the other pages
 * titles and links sit straight on the plain ground, where the light would cross them. It
 * is drawn into the top of `#main`, which spans the window, rather than into the padded
 * page. The cards are opaque, so nothing is ever behind a figure.
 */
export function OverviewGradient() {
  const [kind] = useGradient();
  const inGhost = useInGhost();
  const [main] = useState(() => document.getElementById('main'));
  if (kind === 'none' || inGhost || !main) return null;
  return createPortal(
    <BrandGradient
      stops={paletteStops}
      variant={kind}
      crest={0.3}
      className="pointer-events-none absolute inset-x-0 top-0 -z-10 h-[min(70vh,560px)] w-full"
      style={{ maskImage: 'linear-gradient(to bottom, #000 0, #000 45%, transparent 100%)' }}
    />,
    main,
  );
}
