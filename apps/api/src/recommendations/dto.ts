// Severity of a recommendation, from best (good) to needs-attention (warning).
export type RecoSeverity = 'good' | 'info' | 'warning';

// The dimension a recommendation looks at.
export type RecoCategory =
  | 'diversification'
  | 'liquidity'
  | 'regularity'
  | 'crypto'
  | 'tax'
  | 'fees';

export interface Recommendation {
  id: string;
  category: RecoCategory;
  severity: RecoSeverity;
  title: string; // short headline (French, server-rendered)
  detail: string; // one or two actionable sentences
  metric: string | null; // optional highlighted figure (e.g. "70,7 %")
}

export interface RecommendationsResponse {
  score: number; // 0-100 overall portfolio-health score
  recommendations: Recommendation[]; // ordered worst-first (warning, info, good)
}
