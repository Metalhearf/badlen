import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { installLocalStorage } from '../../test/localStorage';

installLocalStorage();

const i18n = (await import('../../i18n')).default;
await i18n.changeLanguage('fr');
const { SavingsGoal } = await import('./SavingsGoal');

/** jsdom lays nothing out, so recharts measures a box of zero and draws no SVG. */
class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}
globalThis.ResizeObserver ??= ResizeObserverStub as never;
Element.prototype.getBoundingClientRect = () =>
  ({ width: 640, height: 256, top: 0, left: 0, right: 640, bottom: 256, x: 0, y: 0 }) as DOMRect;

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
describe('SavingsGoal : l epargne mensuelle requise', () => {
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
