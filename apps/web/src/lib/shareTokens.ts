const KEY = 'badlen:share-tokens';

/**
 * The server keeps only the hash of a link's token, so the address can be copied again only
 * from the browser that created it. A link made elsewhere is listed without its address.
 */
export function readShareTokens(): Record<string, string> {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, string>;
  } catch {
    return {};
  }
}

export function keepShareToken(id: string, token: string): void {
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...readShareTokens(), [id]: token }));
  } catch {
    // Storage refused: the address stays copyable from the confirmation, once.
  }
}

export function shareAddress(token: string): string {
  return `${window.location.origin}/lien#${token}`;
}
