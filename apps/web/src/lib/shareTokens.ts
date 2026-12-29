import { readStoredJson, writeStoredJson } from './storage';

const KEY = 'badlen:share-tokens';

/**
 * The server keeps only the hash of a link's token, so the address can be copied again only
 * from the browser that created it. A link made elsewhere is listed without its address.
 */
export function readShareTokens(): Record<string, string> {
  const stored = readStoredJson(KEY);
  return stored && typeof stored === 'object' ? (stored as Record<string, string>) : {};
}

export function keepShareToken(id: string, token: string): void {
  writeStoredJson(KEY, { ...readShareTokens(), [id]: token });
}

export function shareAddress(token: string): string {
  return `${window.location.origin}/lien#${token}`;
}
