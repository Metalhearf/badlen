import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { installLocalStorage } from '../test/localStorage';
import { PREF_LANG_KEY } from '../lib/prefs';

installLocalStorage();

const { SignedEur, SignedPct, signedEurClass, signedEurText, signedPctClass, signedPctText } =
  await import('./SignedFigure');
const i18n = (await import('../i18n')).default;

/**
 * The six rules of a signed figure, pinned where they are decided.
 *
 * They were five copies, one per screen, and they disagreed on every one of them. What
 * follows is not a description of the drawing but of the decisions: a caller that puts a
 * plus on a zero, a green on an absence or one decimal where the rest of the app writes
 * two now has to come through here and change the rule for everybody, which is the whole
 * point of there being one module.
 */
beforeAll(async () => {
  localStorage.setItem(PREF_LANG_KEY, 'fr');
  await i18n.changeLanguage('fr');
});

afterEach(cleanup);

const POSITIVE = 'text-positive';
const NEGATIVE = 'text-negative';
const NEUTRAL = 'text-ink-soft';
/** French groups its digits with a narrow no-break space, which is what Intl writes. */
const NBSP = '\u202f';
/** And it separates the amount from its currency with an ordinary no-break space. */
const EUR = '\u00a0\u20ac';

describe('un montant signe', () => {
  it('ecrit le signe, en toutes lettres et non par un chevron seul', () => {
    expect(signedEurText(1234.5)).toBe(`+1${NBSP}234,50${EUR}`);
    expect(signedEurText(-1234.5)).toBe(`-1${NBSP}234,50${EUR}`);
    expect(signedPctText(12.345)).toBe('+12,35 %');
    expect(signedPctText(-12.345)).toBe('-12,35 %');
  });

  it('laisse le zero neutre et sans signe: une periode plate n est pas un gain', () => {
    expect(signedEurText(0)).toBe(`0,00${EUR}`);
    expect(signedEurClass(0)).toBe(NEUTRAL);
    expect(signedPctText(0)).toBe('0,00 %');
    expect(signedPctClass(0)).toBe(NEUTRAL);
  });

  it('decide ce zero a la precision affichee, et non sur la valeur brute', () => {
    // Four tenths of a cent is a rise, and it prints `0,00 €`. A figure written as a
    // nothing may not be coloured and signed as a something.
    expect(signedEurText(0.004)).toBe(`0,00${EUR}`);
    expect(signedEurClass(0.004)).toBe(NEUTRAL);
    expect(signedEurClass(-0.004)).toBe(NEUTRAL);
    // And the cent above it is a rise again, in the ink of one.
    expect(signedEurText(0.005)).toBe(`+0,01${EUR}`);
    expect(signedEurClass(0.005)).toBe(POSITIVE);
    // The same question on the ratio, at the same two decimals.
    expect(signedPctText(0.004)).toBe('0,00 %');
    expect(signedPctClass(0.004)).toBe(NEUTRAL);
  });

  it('ne confond pas le vide avec le zero', () => {
    // "Nobody knows" and "it did not move" are two different sentences. The dash carries
    // the neutral ink, because the two coloured ones are claims about a direction.
    expect(signedEurText(null)).toBe('—');
    expect(signedEurClass(null)).toBe(NEUTRAL);
    expect(signedPctText(null)).toBe('—');
  });

  it('ne dessine aucune pastille quand il n y a pas de taux a annoncer', () => {
    const { container } = render(<SignedPct value={null} />);
    // Not an empty pill: a drawn box saying nothing is a claim of its own.
    expect(container.textContent).toBe('');
    expect(container.querySelector('span')).toBeNull();
  });

  it('colore chaque figure par son propre signe', () => {
    expect(signedEurClass(12)).toBe(POSITIVE);
    expect(signedEurClass(-12)).toBe(NEGATIVE);
    expect(signedPctClass(12)).toBe(POSITIVE);
    expect(signedPctClass(-12)).toBe(NEGATIVE);
  });

  it('ecrit deux decimales des deux cotes', () => {
    expect(signedEurText('1000')).toBe(`+1${NBSP}000,00${EUR}`);
    expect(signedPctText(15)).toBe('+15,00 %');
    expect(signedPctText(4.761)).toBe('+4,76 %');
  });

  it('prend le montant tel qu il est arrive du fil, sans Number() sur le chemin', () => {
    // Amounts travel as decimal strings, and the sign is decided on the string in
    // Decimal (`signAtPrecision`): a sub-cent string is flat, and a cent is a rise.
    // `Number()` on an amount is the defect this codebase is written against
    // (`common/decimal-input.ts`).
    expect(signedEurClass('-0.001')).toBe(NEUTRAL);
    expect(signedEurClass('0.001')).toBe(NEUTRAL);
    expect(signedEurClass('-0.01')).toBe(NEGATIVE);
    expect(signedEurText('0.004')).toBe(`0,00${EUR}`);
    expect(signedEurText('-2500.5')).toBe(`-2${NBSP}500,50${EUR}`);
  });

  it('porte le chevron comme une forme, en plus de la couleur, et jamais sur un plat', () => {
    const { container: up } = render(<SignedPct value={5} />);
    expect(up.querySelector('svg')).toBeTruthy();
    expect(up.querySelector('svg')?.getAttribute('class')).not.toContain('rotate-180');
    cleanup();

    const { container: down } = render(<SignedPct value={-5} />);
    expect(down.querySelector('svg')?.getAttribute('class')).toContain('rotate-180');
    cleanup();

    // A caret is a direction, and a flat figure has none.
    const { container: flat } = render(<SignedPct value={0} />);
    expect(flat.querySelector('svg')).toBeNull();
  });

  it('pose la pastille sur un fond neutre, jamais sur une teinte de son encre', () => {
    // The whole family this app measured away: an accent sits at its own floor against
    // `--surface-2`, so a wash of itself has nothing left to spend. See
    // `selfTintedGrounds.test.ts`, which holds the arithmetic and now names this file.
    const { container } = render(<SignedPct value={5} />);
    const pill = container.querySelector('span')!;
    expect(pill.className).toContain('bg-surface-2');
    expect(pill.className).toContain(POSITIVE);
  });

  it('affiche le tiret plutot que rien quand les euros sont absents', () => {
    render(<SignedEur value={null} />);
    expect(screen.getByText('—')).toBeTruthy();
  });
});
