/**
 * The name a downloaded backup lands under, in the reader's downloads folder.
 *
 * One name for one content. Three buttons take the same full-scope backup, so all
 * three have to land under the same name: one writing `badlen-backup-…` where another
 * writes `badlen-export-…`, for bytes that are identical, makes the name say which
 * button was pressed rather than what the file holds.
 *
 * What the name does have to say is whether a passphrase seals the file, because
 * that is the one whose loss has no recourse: no reset, no recovery code, and the
 * instance that wrote it cannot open it either. Six months later, in a folder, a
 * sealed file and a readable one are otherwise indistinguishable.
 *
 * `chiffre` carries no accent, on purpose. The app already writes
 * `badlen-codes-recuperation.txt`, French without accents, and an accent in a file
 * name travels badly as an attachment and through some tools. The extension stays
 * last so the import file picker keeps filtering on `.json` and an editor still
 * recognises the format.
 *
 * The stamp goes to the second (YYYY-MM-DD_HH-MM-SS) so two backups taken the same
 * day do not overwrite each other.
 */
export function backupFileName({ encrypted = false } = {}): string {
  const stamp = new Date().toISOString().slice(0, 19).replace('T', '_').replace(/:/g, '-');
  return `badlen-export-${stamp}${encrypted ? '.chiffre' : ''}.json`;
}
