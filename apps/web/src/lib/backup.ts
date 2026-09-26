/**
 * The name a downloaded backup lands under, in the reader's downloads folder.
 *
 * One name for one content: several buttons take the same full-scope backup, and a name
 * that differed between them would say which button was pressed rather than what the file
 * holds.
 *
 * What the name does have to say is whether a passphrase seals the file, because that is
 * the loss with no recourse -- no reset, no recovery code, and the instance that wrote it
 * cannot open it either. In a folder six months later the two are otherwise
 * indistinguishable.
 *
 * `chiffre` carries no accent, like `badlen-codes-recuperation.txt`: an accent in a file
 * name travels badly as an attachment and through some tools. The extension stays last so
 * the import file picker keeps filtering on `.json`.
 *
 * The stamp goes to the second so two backups taken the same day do not overwrite each
 * other.
 */
export function backupFileName({ encrypted = false } = {}): string {
  const stamp = new Date().toISOString().slice(0, 19).replace('T', '_').replace(/:/g, '-');
  return `badlen-export-${stamp}${encrypted ? '.chiffre' : ''}.json`;
}
