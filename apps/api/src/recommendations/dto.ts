// Severity of a recommendation, from best (good) to needs-attention (warning).
export type RecoSeverity = 'good' | 'info' | 'warning';

// The dimension a recommendation looks at.
type RecoCategory =
  'diversification' | 'liquidity' | 'regularity' | 'crypto' | 'tax' | 'caps' | 'fees';

/**
 * The one thing a card is about, when that thing has a screen of its own.
 *
 * Named and never addressed: a path is the web app's business, and this response is also
 * read by `/v1`. What travels is what the sentence talks about, so the browser can offer
 * to open it and anything else can ignore it.
 *
 * An account carries the category it is filed under because that is what its address is
 * built from (`accountCategoryOf`), and asking the browser to fetch every account just to
 * learn it would make this page load the whole portfolio to draw one link.
 *
 * A card whose subject is the portfolio at large carries none: a link has to land on the
 * thing the sentence names, and a page about everything is not that thing.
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
   * The calendar day this advice counts down to, as `YYYY-MM-DD`, or null when it
   * counts down to nothing.
   *
   * The remaining delay is deliberately not rendered here, unlike every other
   * sentence in this module. A delay is the one figure that goes stale on its own:
   * rendered into a string, it would be as old as the response the reader's cache
   * still holds, and would say "in 487 days" on the 488th. It is also the one figure
   * this process cannot compute, since counting calendar days needs the reader's
   * timezone and this one runs in UTC. So the day travels as a day and the reader's
   * browser does the subtraction, on every render (`lib/date.ts`).
   */
  deadline: string | null;
}

export interface RecommendationsResponse {
  /**
   * 0-100 overall portfolio-health score, or null when not a single dimension
   * applied. Null rather than 100: a portfolio nothing could be measured on is
   * unknown, not perfect, and a 100 would open an empty account on a full green bar
   * reading 100 / 100 "Solide".
   */
  score: number | null;
  recommendations: Recommendation[]; // ordered worst-first (warning, info, good)
}
