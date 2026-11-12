import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { installLocalStorage } from '../../test/localStorage';
import { stubElementRect } from '../../test/rect';

installLocalStorage();

const i18n = (await import('../../i18n')).default;
await i18n.changeLanguage('fr');
const { SavingsGoal } = await import('./SavingsGoal');

stubElementRect(640, 256);

afterEach(() => {
  cleanup();
  localStorage.clear();
});

/**
 * What the tool promises is an amount to set aside each month, and that amount depends
 * entirely on how the typed rate is compounded.
 *
 * The three simulators open on the same figure and have to read it the same way: an
 * effective annual rate, whose equivalent monthly rate is `(1 + r)^(1/12) - 1`. Dividing
 * by twelve instead raises the effective rate and understates the effort asked, by more
 * the longer the horizon, and the reader only finds the amount was too low at the end.
 *
 * The figure pinned below is the effective convention's. A convention changed in one of
 * the three tools alone reddens here.
 */
describe('SavingsGoal: the monthly saving required', () => {
  const required = () => screen.getByText(/Épargne mensuelle requise/).parentElement!.textContent;

  it('compounds the typed rate as an effective annual rate', () => {
    render(<SavingsGoal />);
    // A target, a starting amount, ten years, and the shipped effective rate.
    expect((required() ?? '').replace(/\s/g, ' ')).toContain('523,87 €');
  });

  it('follows the rate the reader typed', () => {
    render(<SavingsGoal />);
    const rateField = screen.getByLabelText(/Taux annuel/) as HTMLInputElement;
    fireEvent.change(rateField, { target: { value: '0' } });

    // At a rate of zero, only the arithmetic is left: what is missing over the months.
    expect((required() ?? '').replace(/\s/g, ' ')).toContain('791,67 €');
  });
});

describe('SavingsGoal: a start that grows past the goal', () => {
  it('never says the start already exceeds a goal it is below', () => {
    render(<SavingsGoal />);
    fireEvent.change(screen.getByLabelText(/Capital de départ/), { target: { value: '60000' } });

    // 60 000 at 7,1 % for ten years is about 119 000: no saving needed, yet 60 000 < 100 000.
    expect(screen.getByText(/Votre capital de départ/).textContent).not.toMatch(/dépasse/);
  });
});
