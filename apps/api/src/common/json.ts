import { Prisma } from '@prisma/client';

// Petits utilitaires typés pour localiser la frontière non sûre autour du JSON Prisma.

/** Métadonnées d'un portefeuille crypto stockées dans `Account.connectorMeta`. */
export interface CryptoMeta {
  chain: 'BTC' | 'ETH';
  address: string;
}

/**
 * Marque une valeur applicative comme JSON d'entrée Prisma. Concentre en un seul
 * endroit la conversion vers `Prisma.InputJsonValue` (sinon dispersée en casts).
 */
export function toJson(v: unknown): Prisma.InputJsonValue {
  return v as Prisma.InputJsonValue;
}

/**
 * Lit `connectorMeta` avec une vérification de forme à l'exécution: renvoie la
 * forme `CryptoMeta` seulement si `chain` vaut BTC/ETH et `address` est une chaîne,
 * sinon `null`.
 */
export function readConnectorMeta(account: {
  connectorMeta: Prisma.JsonValue | null;
}): CryptoMeta | null {
  const meta = account.connectorMeta;
  if (!meta || typeof meta !== 'object' || Array.isArray(meta)) return null;
  const m = meta as Record<string, unknown>;
  if ((m.chain === 'BTC' || m.chain === 'ETH') && typeof m.address === 'string') {
    return { chain: m.chain, address: m.address };
  }
  return null;
}
