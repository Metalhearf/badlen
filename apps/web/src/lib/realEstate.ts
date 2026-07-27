// Rich real-estate sheet stored in Account.details (JSON). The account columns
// keep the "core" fields (realEstateKind = category, areaSqm, builtYear, address,
// openedAt = purchase date); everything below is the extended sheet.

export type PropertyType =
  | 'appartement'
  | 'maison'
  | 'parking'
  | 'immeuble'
  | 'terrain'
  | 'local_commercial'
  | 'autre';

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
  purchasePrice?: number; // prix d'achat hors frais
  dpe?: Dpe;
  agencyFees?: number; // frais d'agence
  notaryFees?: number; // frais de notaire
  worksFees?: number; // frais de travaux
  furnishingFees?: number; // frais d'ameublement
  floor?: number; // etage de l'appartement
  buildingFloors?: number; // nb d'etages du batiment
  rooms?: number; // nb de pieces
  bathrooms?: number; // nb de salles de bains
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
