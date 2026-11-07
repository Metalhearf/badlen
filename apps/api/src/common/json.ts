import { Prisma } from '../generated/prisma/client';

/** Metadata for a crypto wallet stored in `Account.connectorMeta`. */
export interface CryptoMeta {
  chain: 'BTC' | 'ETH';
  address: string;
}

/** The one cast of an application value to Prisma input JSON. */
export function toJson(v: unknown): Prisma.InputJsonValue {
  return v as Prisma.InputJsonValue;
}

/** `connectorMeta` when it has the `CryptoMeta` shape, else null. */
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
