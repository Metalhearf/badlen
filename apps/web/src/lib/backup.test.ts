// @vitest-environment node
// Nothing here renders: the claim is about one file name.
import { describe, expect, it } from 'vitest';
import { backupFileName } from './backup';

/**
 * One name for one content, and a name that says the one thing whose loss has no
 * recourse. Three buttons take the same full-scope backup; two of them wrote
 * `badlen-backup-…` and one wrote `badlen-export-…` for identical bytes, and nothing
 * anywhere said whether a passphrase sealed the file.
 */
describe('backupFileName', () => {
  const STAMPED = /^badlen-export-\d{4}-\d{2}-\d{2}_\d{2}-\d{2}-\d{2}/;

  it('names a readable backup, stamped to the second', () => {
    const name = backupFileName();
    expect(name).toMatch(STAMPED);
    expect(name.endsWith('.json')).toBe(true);
    expect(name).not.toContain('chiffre');
  });

  it('says on the sealed one that it is sealed', () => {
    expect(backupFileName({ encrypted: true })).toMatch(/^badlen-export-.+\.chiffre\.json$/);
  });

  // Without an accent, like the recovery codes file the app already writes, because an
  // accent in a file name travels badly as an attachment and through some tools.
  it('writes the sealed marker without an accent', () => {
    expect(backupFileName({ encrypted: true })).not.toContain('é');
  });

  // Last, so the import file picker keeps filtering on it and an editor still knows the
  // format: the marker is a middle segment, never the extension.
  it('keeps .json last on both forms', () => {
    for (const name of [backupFileName(), backupFileName({ encrypted: true })]) {
      expect(name.endsWith('.json')).toBe(true);
    }
  });

  it('does not collide with a backup taken the same day', () => {
    // The stamp carries hours, minutes and seconds, so two backups on one day are two
    // files rather than one overwriting the other.
    expect(backupFileName()).toMatch(/_\d{2}-\d{2}-\d{2}/);
  });
});
