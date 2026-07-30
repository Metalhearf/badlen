import { Prisma } from '../generated/prisma/client';

// Small typed helpers to pin down the unsafe boundary around Prisma JSON.

/** Metadata for a crypto wallet stored in `Account.connectorMeta`. */
export interface CryptoMeta {
  chain: 'BTC' | 'ETH';
  address: string;
}

/**
 * Marks an application value as Prisma input JSON. Centralizes in one place the
 * conversion to `Prisma.InputJsonValue` (otherwise scattered as casts).
 */
export function toJson(v: unknown): Prisma.InputJsonValue {
  return v as Prisma.InputJsonValue;
}

/**
 * Reads `connectorMeta` with a runtime shape check: returns the `CryptoMeta`
 * shape only if `chain` is BTC/ETH and `address` is a string, else `null`.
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
