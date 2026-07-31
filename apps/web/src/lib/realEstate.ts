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

// Categories a property can be filed under (Account.realEstateKind), offered by the
// kind selector of both edit dialogs. Stored values, not identifiers: they live in
// the database.
export const REAL_ESTATE_KINDS = [
  'residence_principale',
  'residence_secondaire',
  'locatif',
  'lmnp',
  'scpi',
  'autre',
];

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
// computes the amortization; nothing here recomputes a schedule.
export interface AmortizationPoint {
  date: string;
  balance: number;
  principalCum: number;
  interestCum: number;
}

export interface LoanAmortization {
  accountId: string;
  name: string;
  originalPrincipal: number;
  ratePct: number;
  termMonths: number;
  startDate: string;
  payoffDate: string;
  monthlyPayment: number;
  monthsElapsed: number;
  monthsRemaining: number;
  remainingBalance: number;
  paidPrincipal: number;
  paidInterest: number;
  totalInterest: number;
  progressPct: number;
  currentPrincipal: number;
  currentInterest: number;
  schedule: AmortizationPoint[];
}

export interface PropertyRow {
  accountId: string;
  name: string;
  institution: string | null;
  openedAt: string | null;
  kind: string | null;
  areaSqm: number | null;
  address: string | null;
  builtYear: number | null;
  value: number;
  loan: LoanAmortization | null;
  equity: number;
  ltv: number | null;
  details: Record<string, unknown> | null;
}

export interface RealEstateResponse {
  properties: PropertyRow[];
  loans: LoanAmortization[];
  totals: { propertyValue: number; debt: number; equity: number };
}

// DPE grade colors (A green -> G red), reusing palette tokens.
export const DPE_COLOR: Record<Dpe, string> = {
  A: 'var(--positive)',
  B: 'var(--positive)',
  C: 'var(--c-bonds)',
  D: 'var(--c-bonds)',
  E: 'var(--c-crypto)',
  F: 'var(--c-crypto)',
  G: 'var(--negative)',
};
