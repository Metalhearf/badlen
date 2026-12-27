/**
 * The reader's timeline: the dates their accounts, profile and goals already carry, and the
 * ones only they can state. Labels live in the web locales under `timeline.type.<type>`.
 */

/** One lane of the frise and one box of the filter, in the order both draw them. */
export const TIMELINE_CATEGORIES = [
  'family',
  'work',
  'housing',
  'purchase',
  'credit',
  'account',
  'tax',
  'goal',
  'other',
] as const;
export type TimelineCategory = (typeof TIMELINE_CATEGORIES)[number];

/** A moment is one day; a period has an end, or none while it is still running. */
export type TimelineShape = 'moment' | 'period';

/** How much of a date the reader stated: `2017-03-01` read as a day, a month or a year. */
export const DATE_PRECISIONS = ['day', 'month', 'year'] as const;
export type DatePrecision = (typeof DATE_PRECISIONS)[number];

/**
 * What a reader can state, with its shape. The category is the prefix. The derived types
 * (`account.opened`, `tax.matured`, …) are not here: a reader corrects those at their source.
 */
export const LIFE_EVENT_TYPES = {
  'family.child_birth': 'moment',
  'family.adoption': 'moment',
  'family.pacs': 'moment',
  'family.marriage': 'moment',
  'family.separation': 'moment',
  'family.bereavement': 'moment',
  'family.inheritance': 'moment',
  'family.donation': 'moment',
  'work.studies': 'period',
  'work.apprenticeship': 'period',
  'work.job': 'period',
  'work.unemployment': 'period',
  'work.business': 'period',
  'work.promotion': 'moment',
  'work.raise': 'moment',
  'work.retirement': 'moment',
  'housing.move': 'moment',
  'housing.rental': 'period',
  'housing.purchase': 'moment',
  'housing.sale': 'moment',
  'housing.works': 'moment',
  'purchase.car': 'moment',
  'purchase.equipment': 'moment',
  'purchase.other': 'moment',
  'other.other': 'moment',
} as const satisfies Record<string, TimelineShape>;
export type LifeEventType = keyof typeof LIFE_EVENT_TYPES;
export const LIFE_EVENT_TYPE_KEYS = Object.keys(LIFE_EVENT_TYPES) as LifeEventType[];

/** A note is a label read after the type ("Léa", "12 rue des Lilas"), not a journal. */
export const LIFE_EVENT_NOTE_MAX = 60;

/** The lane a type sits in; an unknown type (from a restore) falls in `other`. */
export function timelineCategoryOf(type: string): TimelineCategory {
  const prefix = type.split('.')[0];
  return (TIMELINE_CATEGORIES as readonly string[]).includes(prefix ?? '')
    ? (prefix as TimelineCategory)
    : 'other';
}

/** The shape a stated type has; an unknown one is a moment. */
export function lifeEventShape(type: string): TimelineShape {
  return Object.hasOwn(LIFE_EVENT_TYPES, type) ? LIFE_EVENT_TYPES[type as LifeEventType] : 'moment';
}

/** Where an item comes from: the reader said it, or a record of theirs dates it. */
export type TimelineSource =
  'stated' | 'event' | 'account' | 'property' | 'loan' | 'profile' | 'goal';

export interface TimelineItem {
  /** Stable across reads: `account:<id>:opened`, `event:<id>`. What a hidden item is kept by. */
  key: string;
  type: string;
  category: TimelineCategory;
  /** `YYYY-MM-DD`, the first day of what was stated. */
  date: string;
  precision: DatePrecision;
  approximate: boolean;
  /** Periods only; null with `ongoing` for a period still running. */
  end: string | null;
  endPrecision: DatePrecision | null;
  ongoing: boolean;
  /** The record it is drawn from: an account, a property, a goal. Null when stated. */
  name: string | null;
  /** The reader's note, or what the record adds (an address, an institution). */
  note: string | null;
  /** The reader's age on that day, for the items the profile dates (retirement). */
  age: number | null;
  source: TimelineSource;
  accountId: string | null;
  onCharts: boolean;
  /** A derived item the reader chose not to see. Sent anyway, so it can be shown again. */
  hidden: boolean;
}

/** A large one-off expense the reader may want on their timeline; nothing is written. */
export interface TimelineSuggestion {
  transactionId: string;
  date: string;
  label: string;
  /** Decimal string, negative: what left. */
  amount: string;
  accountId: string;
}

// shortcut: absolute floors in euros, whatever the reader earns; scale them on their
// monthly spend if large readers find the list too long.
/** The amount, in euros, an expense reaches to be offered: the first, then the one below. */
export const SUGGESTION_FLOORS = [1500, 500] as const;
export const SUGGESTIONS_PER_PAGE = 3;

/** Where the next suggestions start, among the expenses above `floor`, largest first. */
export interface SuggestionCursor {
  skip: number;
  floor: number;
}

/** What `GET /timeline/suggestions` answers, and the first page of every timeline. */
export interface TimelineSuggestionPage {
  suggestions: TimelineSuggestion[];
  /** The transactions the reader said were not notable, among those still offered. */
  dismissedSuggestions: string[];
  /** Null once nothing is left, even under the lowest floor. */
  nextSuggestions: SuggestionCursor | null;
}

export interface TimelineResponse extends TimelineSuggestionPage {
  /** The profile's birth date, which gives the frise its age axis. */
  birthDate: string | null;
  items: TimelineItem[];
}
