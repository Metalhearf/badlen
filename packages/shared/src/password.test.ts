import { describe, expect, it } from 'vitest';
import {
  PASSWORD_MIN_LENGTH,
  PASSWORD_MAX_LENGTH,
  passwordEchoes,
  passwordLength,
} from './password.js';

/**
 * The two halves of what the maintainer decided on 2026-08-17: the minimum came down, and
 * the four things that used to make a password be refused became something the browser
 * merely remarks on.
 */
describe('the password policy', () => {
  /**
   * The figure itself, pinned. Everything else in the repository reads this constant, so
   * a suite that only read it would have gone green on any number at all; this is the one
   * assertion that fails if somebody moves it without meaning to.
   */
  it('asks for twelve characters and allows two hundred', () => {
    expect(PASSWORD_MIN_LENGTH).toBe(12);
    expect(PASSWORD_MAX_LENGTH).toBe(200);
  });

  it('counts code points, so eight emoji are eight characters and not sixteen', () => {
    expect(passwordLength('🔒'.repeat(8))).toBe(8);
    expect('🔒'.repeat(8).length).toBe(16);
  });
});

const ADA = {
  email: 'ada@exemple.fr',
  username: 'ada',
  firstName: 'Ada',
  lastName: 'Lovelace',
};

/**
 * What the browser says next to the field, and — the part that matters — what nothing
 * does about it. These four used to be a refusal from the server; they are now a sentence
 * with no consequence, which is why the assertions here are about what is *recognised*
 * and never about what is allowed.
 */
describe('the pieces of a password that give it away', () => {
  it('recognises the reader’s own identity, the product and the year', () => {
    const year = new Date().getFullYear();
    expect(passwordEchoes('ada-quai-1867', ADA)).toContain('ada');
    expect(passwordEchoes('Lovelace-quai-18', ADA)).toContain('Lovelace');
    expect(passwordEchoes('quai-badlen-186', ADA)).toContain('badlen');
    expect(passwordEchoes(`quai-${year}-brou`, ADA)).toContain(String(year));
    expect(passwordEchoes(`quai-${year + 1}-bro`, ADA)).toContain(String(year + 1));
    // The local part of the email on its own, which is what a reader actually types.
    expect(passwordEchoes('exemple-quai-18', ADA)).toContain('exemple');
  });

  it('says nothing about a password that holds none of them', () => {
    expect(passwordEchoes('xK7#mQ2$vL9!', ADA)).toEqual([]);
    expect(passwordEchoes('girafe cuivre parapluie', ADA)).toEqual([]);
    expect(passwordEchoes('', ADA)).toEqual([]);
  });

  /**
   * The reset form knows a token and no identity, so it passes no owner at all. What is
   * left is the half a stranger could guess from the page: the product's name and the
   * year.
   */
  it('works with no idea who the reader is', () => {
    expect(passwordEchoes('quai-badlen-186')).toContain('badlen');
    expect(passwordEchoes('ada-quai-1867')).toEqual([]);
  });

  /**
   * Quoted back in the reader's own casing, not the account's. A note saying « ada » to
   * somebody who typed `Ada` sends them looking through their password for text that is
   * not in it.
   */
  it('quotes the password’s casing and not the account’s', () => {
    expect(passwordEchoes('AdaLovelace2026!', ADA)[0]).toBe('Lovelace');
    expect(passwordEchoes('ADA-quai-1867', ADA)).toContain('ADA');
  });

  /** Longest first: the caller shows one, and one is the piece covering the most ground. */
  it('puts the longest piece first', () => {
    expect(passwordEchoes('ada-Lovelace-18', ADA)[0]).toBe('Lovelace');
  });

  /**
   * A username of one or two letters is inside almost every password ever typed, and a
   * note that is always on is a note nobody reads. Three is where it starts.
   */
  it('ignores a name too short to mean anything', () => {
    expect(passwordEchoes('xK7#mQ2$vL9!', { username: 'q' })).toEqual([]);
    expect(passwordEchoes('xK7#mQ2$vL9!', { username: 'K7' })).toEqual([]);
    expect(passwordEchoes('xK7#mQ2$vL9!', { username: 'K7#' })).toContain('K7#');
  });

  /** The year is read off the clock, so nobody has to remember to bump a list. */
  it('follows the calendar rather than a literal', () => {
    const later = new Date(Date.UTC(2029, 5, 1));
    expect(passwordEchoes('quai-2029-brou', {}, later)).toContain('2029');
    expect(passwordEchoes('quai-2029-brou', {}, new Date(Date.UTC(2022, 5, 1)))).toEqual([]);
  });
});
