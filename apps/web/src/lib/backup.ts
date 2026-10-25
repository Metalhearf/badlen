/**
 * The name a downloaded backup lands under. One name for one content, whichever button
 * took it, saying only whether a passphrase seals it: that loss has no recourse. `chiffre`
 * without its accent, which travels badly; `.json` last for the import picker; stamped to
 * the second so two backups a day do not overwrite each other.
 */
export function backupFileName({ encrypted = false } = {}): string {
  const stamp = new Date().toISOString().slice(0, 19).replace('T', '_').replace(/:/g, '-');
  return `badlen-export-${stamp}${encrypted ? '.chiffre' : ''}.json`;
}
