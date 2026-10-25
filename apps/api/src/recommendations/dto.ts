export type RecoSeverity = 'good' | 'info' | 'warning';

type RecoCategory =
  'diversification' | 'liquidity' | 'regularity' | 'crypto' | 'tax' | 'caps' | 'fees';

/**
 * The one thing a card is about, when that thing has a screen of its own. Named, never a
 * path: `/v1` reads this too. An account carries its category because its address is
 * built from it. A card about the portfolio at large carries none.
 */
export type RecoSubject =
  | { kind: 'account'; id: string; category: string }
  | { kind: 'accountCategory'; key: string }
  | { kind: 'cushion' }
  | { kind: 'fees' };

export interface Recommendation {
  id: string;
  category: RecoCategory;
  severity: RecoSeverity;
  title: string; // short headline (French, server-rendered)
  detail: string; // one or two actionable sentences
  metric: string | null; // optional highlighted figure (e.g. "70,7 %")
  subject: RecoSubject | null; // what to open to see it, when there is one thing to open
  /**
   * The calendar day this advice counts down to, as `YYYY-MM-DD`, or null. Not a rendered
   * delay: that goes stale in the reader's cache, and counting days needs their timezone,
   * so the browser subtracts on every render (`lib/date.ts`).
   */
  deadline: string | null;
}

export interface RecommendationsResponse {
  /**
   * 0-100 overall portfolio-health score, or null when not a single dimension applied:
   * unknown, not a full green 100.
   */
  score: number | null;
  recommendations: Recommendation[]; // ordered worst-first (warning, info, good)
}
