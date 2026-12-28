// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { compareVersions, isUnseen, parseReleases } from './whatsNew';

/** The seen state is a version number on the account; these are the readings it must get right. */
describe('which What’s new entry is unseen', () => {
  const latest = { version: '0.2.0', date: '2026-12-28', summary: '', highlights: [] };

  it('counts an account with no stored version as having seen nothing', () => {
    expect(isUnseen(latest, '')).toBe(true);
  });

  it('shows an entry newer than the stored version, minor and patch included', () => {
    expect(isUnseen(latest, '0.1.9')).toBe(true);
    expect(isUnseen({ ...latest, version: '0.10.0' }, '0.9.0')).toBe(true);
  });

  it('hides it for an account created on a development build of that very version', () => {
    expect(isUnseen(latest, '0.2.0-dev')).toBe(false);
    expect(compareVersions('0.2.0-dev', '0.2.0')).toBe(0);
  });

  it('has nothing to show before any entry is loaded', () => {
    expect(isUnseen(undefined, '')).toBe(false);
  });
});

describe('reading a language’s entries', () => {
  it('orders them newest first whatever the file order, and drops a malformed one', () => {
    const bundle = {
      releases: {
        '0.2.0': { date: '2026-12-28', summary: 'b', highlights: { '1': 'x', '2': 'y' } },
        '0.10.0': { date: '2027-03-01', summary: 'c', highlights: { '1': 'z' } },
        '0.1.0': { summary: 'no date' },
      },
    };

    expect(parseReleases(bundle).map((r) => r.version)).toEqual(['0.10.0', '0.2.0']);
    expect(parseReleases(bundle)[1]!.highlights).toEqual(['x', 'y']);
    expect(parseReleases(undefined)).toEqual([]);
  });
});
