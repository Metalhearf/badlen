/** The charts a read-only link can carry; a link holds at least one. */
export const SHARE_CHARTS = ['net_worth', 'allocation', 'spending'] as const;
export type ShareChart = (typeof SHARE_CHARTS)[number];

/** The charts a link carries when its owner does not choose. */
export const SHARE_DEFAULT_CHARTS: readonly ShareChart[] = ['net_worth', 'allocation'];

/** Proportions never carry an amount; amounts carry both. */
export const SHARE_MODES = ['proportions', 'amounts'] as const;
export type ShareMode = (typeof SHARE_MODES)[number];

export const SHARE_DAYS = [7, 30, 90] as const;
export const SHARE_DEFAULT_DAYS = 30;

/** Wrong codes that close a link for the day. */
export const SHARE_CODE_TRIES = 5;

/** What the page of a link shows, which is all the public route ever answers. */
export interface SharedView {
  holder: string;
  /** ISO instant the link stops opening. */
  until: string;
  mode: ShareMode;
  netWorth?: {
    /** Percent change over the year, net of what the owner paid in. */
    changePct: number | null;
    /** The one-year curve as an index: 100 on its first day. */
    curve: { date: string; index: number }[];
    /** Amounts mode only. */
    net?: string;
    change?: string;
    amounts?: { date: string; net: string }[];
  };
  allocation?: {
    slices: { assetClass: string; pct: number; valueEur?: string }[];
  };
  spending?: {
    categories: { category: string; pct: number; amount?: string }[];
    total?: string;
  };
}

/** What the page shows before the code is typed, when the link has one. */
export interface SharedGate {
  needsCode: true;
  holder: string;
  until: string;
}
