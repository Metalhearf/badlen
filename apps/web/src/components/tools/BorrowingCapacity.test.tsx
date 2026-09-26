import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { HCSF_MAX_DEBT_RATIO_PCT } from '@badlen/shared';
import { installLocalStorage } from '../../test/localStorage';

installLocalStorage();

const i18n = (await import('../../i18n')).default;
await i18n.changeLanguage('fr');
const { BorrowingCapacity } = await import('./BorrowingCapacity');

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
 * Le plafond HCSF etait ecrit sept fois, et la note sous le resultat contredisait le
 * champ juste au-dessus d elle : le taux d endettement est un champ que le lecteur
 * modifie (`min=1 max=100`), et la phrase disait 35 quoi qu il ait tape.
 */
describe('BorrowingCapacity: the note and the field say the same rate', () => {
  const note = () => (screen.getByText(/Règle HCSF/).textContent ?? '').replace(/\s/g, ' ');
  const ratioField = () => screen.getByLabelText(/Taux d'endettement max/) as HTMLInputElement;

  it('opens on the shared regulatory ceiling, and not on a literal', () => {
    render(<BorrowingCapacity />);
    expect(ratioField().value).toBe(String(HCSF_MAX_DEBT_RATIO_PCT));
    expect(note()).toContain(`${HCSF_MAX_DEBT_RATIO_PCT} % de vos revenus nets`);
  });

  it('follows the rate the reader typed', () => {
    render(<BorrowingCapacity />);
    fireEvent.change(ratioField(), { target: { value: '33' } });

    expect(ratioField().value).toBe('33');
    expect(note()).toContain('33 % de vos revenus nets');
    expect(note()).not.toContain('35 %');
  });
});
