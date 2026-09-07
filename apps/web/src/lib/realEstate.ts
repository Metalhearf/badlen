// The real-estate domain as the interface reads it: the rich sheet stored in
// Account.details (JSON), and the shape of what /real-estate answers. The account
// columns keep the "core" fields (realEstateKind = category, areaSqm, builtYear,
// address, openedAt = purchase date); the sheet below is everything else.

export type PropertyType =
  'appartement' | 'maison' | 'parking' | 'immeuble' | 'terrain' | 'local_commercial' | 'autre';

export type Dpe = 'A' | 'B' | 'C' | 'D' | 'E' | 'F' | 'G';
export type Quality = 'entree' | 'milieu' | 'haut' | 'exception';
export type Condition = 'a_renover' | 'bien_entretenu' | 'neuf_renove';

export interface Amenity {
  quality?: Quality;
  condition?: Condition;
}

export interface RealEstateDetails {
  description?: string;
  propertyType?: PropertyType;
  purchasePrice?: number; // purchase price, fees excluded
  dpe?: Dpe;
  agencyFees?: number; // agency fees
  notaryFees?: number; // notary fees
  worksFees?: number; // renovation works
  furnishingFees?: number; // furnishing
  floor?: number; // which floor the flat is on
  buildingFloors?: number; // floors in the building
  rooms?: number; // number of rooms
  bathrooms?: number; // number of bathrooms
  garages?: number;
  parkingSpots?: number; // places de parking
  gardenSqm?: number; // jardin m2
  balconySqm?: number; // balcon / terrasse m2
  elevator?: boolean; // ascenseur
  isNew?: boolean; // neuf
  furnished?: boolean; // meuble
  amenities?: Partial<Record<AmenityKey, Amenity>>;
}

export const PROPERTY_TYPES: PropertyType[] = [
  'appartement',
  'maison',
  'parking',
  'immeuble',
  'terrain',
  'local_commercial',
  'autre',
];
export const DPE_GRADES: Dpe[] = ['A', 'B', 'C', 'D', 'E', 'F', 'G'];
export const QUALITY_LEVELS: Quality[] = ['entree', 'milieu', 'haut', 'exception'];
export const CONDITION_LEVELS: Condition[] = ['a_renover', 'bien_entretenu', 'neuf_renove'];

export const AMENITY_KEYS = ['kitchen', 'bathroom', 'flooring', 'windows', 'general'] as const;
export type AmenityKey = (typeof AMENITY_KEYS)[number];

// The property fields are typed as text while a form is open, so a blank means
// "unset" rather than zero, and a French keyboard's comma is a decimal point.
export function parseDecimal(s: string): number | undefined {
  return s.trim() === '' ? undefined : Number(s.replace(',', '.'));
}

// GET /real-estate, as the page, its cards and the edit dialog read it. The API
// computes the amortization and the three totals; nothing here recomputes either.
interface AmortizationPoint {
  date: string;
  balance: number;
  principalCum: number;
  interestCum: number;
}

/** The MODEL a loan's terms imply, null when they cannot build one. See `LoanRow`. */
interface LoanSchedule {
  payoffDate: string;
  monthlyPayment: number;
  monthsElapsed: number;
  monthsRemaining: number;
  /** Where the schedule says the balance stands today, which is not what is owed. */
  modelledBalance: number;
  paidPrincipal: number;
  paidInterest: number;
  totalInterest: number;
  progressPct: number;
  currentPrincipal: number;
  currentInterest: number;
  points: AmortizationPoint[];
}

/**
 * A loan: what it owes, the terms it was typed with, and the model they imply.
 *
 * `remainingBalance` is the balance the READER stated -- the same figure net worth
 * subtracts -- and the schedule beside it is a model that answers the split, the payoff
 * day and the charts, and no total. A loan with no schedule still owes what it owes: it
 * has no repartition, which is all `schedule: null` means.
 */
export interface LoanRow {
  accountId: string;
  name: string;
  archived: boolean;
  remainingBalance: number;
  balanceAsOf: string | null;
  originalPrincipal: number;
  ratePct: number;
  termMonths: number | null;
  startDate: string | null;
  schedule: LoanSchedule | null;
}

export interface PropertyRow {
  accountId: string;
  name: string;
  archived: boolean;
  institution: string | null;
  openedAt: string | null;
  kind: string | null;
  areaSqm: number | null;
  address: string | null;
  builtYear: number | null;
  value: number;
  /** Day that value was stated (YYYY-MM-DD), null when the property carries no
   * balance at all. Nothing refreshes an estimate, so the figure is exactly as
   * old as this. */
  balanceAsOf: string | null;
  loan: LoanRow | null;
  equity: number;
  ltv: number | null;
  details: Record<string, unknown> | null;
}

export interface RealEstateResponse {
  properties: PropertyRow[];
  loans: LoanRow[];
  totals: { propertyValue: number; debt: number; equity: number };
}

/**
 * DPE grade colours, A green to G red — the scale of the French energy label.
 *
 * Fixed values rather than palette tokens, and that is the point: the grade scale is a
 * convention a reader recognises from the label on the listing, not a decoration. A
 * chosen palette should no more restyle it than it should restyle a traffic light. It
 * also fixes a contrast failure the tokens caused: seven grades reusing four
 * theme-relative accents meant near-white text on yellow at 1.97:1, the worst contrast
 * left in the app, and no static text colour could fix it because the accents' lightness
 * flips from one palette to the next.
 *
 * These hex values approximate the label; they are **not** verified against the arrêté
 * that defines it. What is verified is the property that matters — black text clears
 * 4.5:1 on all seven, the worst being G at 5.21 — and `realEstate.test.ts`, the sibling
 * of this file, pins both the floor and that worst case by grade, so the exact values can
 * be corrected without touching anything else and a correction that dims the contrast
 * fails there instead of shipping.
 */
export const DPE_COLOR: Record<Dpe, string> = {
  A: '#319834',
  B: '#33cc31',
  C: '#cbfc34',
  D: '#fbfe06',
  E: '#fbcc05',
  F: '#fc9935',
  G: '#fc0d1b',
};

/** The one text colour legible on every grade above. See DPE_COLOR. */
export const DPE_INK = '#000000';
