import { describe, it, expect } from 'vitest';
import {
  formatIban,
  isValidBic,
  isValidIban,
  maskIban,
  normalizeBic,
  normalizeIban,
} from './bank-identifiers.js';

// A well-formed French IBAN, the length a reader of this app is most likely to type.
const FR = 'FR7630006000011234567890189';
// A shorter one and a longer one, so the check is not tuned to twenty-seven characters.
const BE = 'BE68539007547034';
const MT = 'MT84MALT011000012345MTLCAST001S';

describe('IBAN', () => {
  it('accepts a well-formed IBAN however it was typed', () => {
    expect(isValidIban(FR)).toBe(true);
    expect(isValidIban('fr76 3000 6000 0112 3456 7890 189')).toBe(true);
    expect(isValidIban('FR76-3000-6000-0112-3456-7890-189')).toBe(true);
  });

  it('accepts the short and the long end of the range', () => {
    expect(isValidIban(BE)).toBe(true);
    expect(isValidIban(MT)).toBe(true);
  });

  it('refuses what is not the shape of an IBAN at all', () => {
    expect(isValidIban('')).toBe(false);
    expect(isValidIban('FR76')).toBe(false);
    expect(isValidIban('7630006000011234567890189')).toBe(false); // no country
    expect(isValidIban('FRXX30006000011234567890189')).toBe(false); // no check digits
    expect(isValidIban(`${FR}0123456789012345`)).toBe(false); // past thirty-four
  });

  it('catches the two slips the checksum exists for', () => {
    // One digit wrong, and two neighbours swapped: both pass any shape test.
    expect(isValidIban('FR7630006000011234567890188')).toBe(false);
    expect(isValidIban('FR7630006000011234567809189')).toBe(false);
  });

  it('normalizes to what is stored, and formats to what is read aloud', () => {
    expect(normalizeIban('fr76 3000 6000 0112 3456 7890 189')).toBe(FR);
    expect(formatIban(FR)).toBe('FR76 3000 6000 0112 3456 7890 189');
  });

  it('masks everything but the head that identifies it and the tail banks print', () => {
    // Twenty-seven characters, so the last printed group is three long and the mask
    // ends on it rather than one character short of it.
    expect(maskIban(FR)).toBe('FR76 •••• •••• •••• •••• •••• 189');
    expect(maskIban(MT)).toBe('MT84 •••• •••• •••• •••• •••• •••• 01S');
    // A length that is a multiple of four keeps a four-character tail.
    expect(maskIban(BE)).toBe('BE68 •••• •••• 7034');
  });

  it('leaves no group half masked, whatever the length', () => {
    for (const iban of [FR, BE, MT]) {
      for (const group of maskIban(iban).split(' ')) {
        expect(/^•+$|^[^•]+$/.test(group)).toBe(true);
      }
    }
  });

  it('leaves an IBAN too short to have a middle alone rather than emptying it', () => {
    // Not a storable IBAN, but `maskIban` is a display function and gets handed
    // whatever the column holds, including a row written before the checks existed.
    expect(maskIban('FR7612345678')).toBe('FR76 •••• 5678');
    expect(maskIban('FR761234')).toBe('FR76 1234');
  });
});

describe('BIC', () => {
  it('accepts the eight- and eleven-character forms', () => {
    expect(isValidBic('BNPAFRPP')).toBe(true);
    expect(isValidBic('BNPAFRPPXXX')).toBe(true);
    expect(isValidBic('bnpa fr pp xxx')).toBe(true);
  });

  it('refuses every other length, and digits where letters belong', () => {
    expect(isValidBic('')).toBe(false);
    expect(isValidBic('BNPAFRP')).toBe(false);
    expect(isValidBic('BNPAFRPPX')).toBe(false);
    expect(isValidBic('BNPAFRPPXX')).toBe(false);
    expect(isValidBic('BNPAFRPPXXXX')).toBe(false);
    expect(isValidBic('BNP1FRPP')).toBe(false);
  });

  it('normalizes to what is stored', () => {
    expect(normalizeBic('bnpa fr pp')).toBe('BNPAFRPP');
  });
});
