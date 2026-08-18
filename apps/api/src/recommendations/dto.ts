// Severity of a recommendation, from best (good) to needs-attention (warning).
export type RecoSeverity = 'good' | 'info' | 'warning';

// The dimension a recommendation looks at.
type RecoCategory = 'diversification' | 'liquidity' | 'regularity' | 'crypto' | 'tax' | 'fees';

export interface Recommendation {
  id: string;
  category: RecoCategory;
  severity: RecoSeverity;
  title: string; // short headline (French, server-rendered)
  detail: string; // one or two actionable sentences
  metric: string | null; // optional highlighted figure (e.g. "70,7 %")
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
