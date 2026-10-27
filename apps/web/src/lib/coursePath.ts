import { COURSE_OUTLINE } from './courseOutline';

/**
 * Where the course starts for a reader whose advice raises something: the lessons each
 * category of advice card is about, in reading order. Keyed by the card's category, so the
 * reader's situation is judged once, by the rules that write their advice, and never again
 * here. Content-free like `courseOutline.ts`, which `coursePath.test.ts` holds every id to.
 */
export const PATH_TRACKS = {
  liquidity: [
    'reserve-de-precaution',
    'support-de-reserve',
    'livrets-d-abord',
    'combler-l-ecart',
    'reserve-trop-grosse',
  ],
  diversification: [
    'repartition-d-abord',
    'risque-specifique',
    'doublons',
    'plafonds-et-ordre',
    'reequilibrage',
  ],
  regularity: [
    'virement-programme',
    'versements-reguliers',
    'investissement-programme',
    'meilleures-seances',
    'routine',
  ],
  crypto: [
    'familles-de-jetons',
    'plateforme-et-creance',
    'phrase-de-recuperation',
    'perte-acceptable',
    'crypto-fiscalite',
  ],
  tax: ['ouvrir-tot', 'pea', 'assurance-vie', 'rachat-assurance-vie'],
  caps: ['ordre-de-remplissage', 'livrets-d-abord', 'pea', 'compte-titres'],
  fees: ['frais-composes', 'frais-deux-niveaux', 'fonds-indiciel', 'vieux-contrat'],
} satisfies Record<string, string[]>;
export type PathTrack = keyof typeof PATH_TRACKS;

/** Past this many tracks the path is the whole course again, only reordered. */
const MAX_TRACKS = 3;

/** The tracks a reader's advice raises: warnings, then remarks, never what is fine. */
export function pathTracks(advice: readonly { category: string; severity: string }[]): PathTrack[] {
  const raised = [
    ...advice.filter((a) => a.severity === 'warning'),
    ...advice.filter((a) => a.severity === 'info'),
  ];
  return [...new Set(raised.map((a) => a.category))]
    .filter((c): c is PathTrack => c in PATH_TRACKS)
    .slice(0, MAX_TRACKS);
}

/** Every lesson once: the raised tracks' first, then the rest of the course in its order. */
export function pathOrder(
  tracks: readonly PathTrack[],
  outline: readonly { slug: string; lessons: string[] }[] = COURSE_OUTLINE,
): { slug: string; id: string; track?: PathTrack }[] {
  const slugOf = new Map(outline.flatMap((c) => c.lessons.map((id) => [id, c.slug])));
  const trackOf = new Map<string, PathTrack>();
  for (const t of tracks) for (const id of PATH_TRACKS[t]) if (!trackOf.has(id)) trackOf.set(id, t);
  return [...new Set([...trackOf.keys(), ...slugOf.keys()])]
    .filter((id) => slugOf.has(id))
    .map((id) => ({ slug: slugOf.get(id)!, id, track: trackOf.get(id) }));
}
