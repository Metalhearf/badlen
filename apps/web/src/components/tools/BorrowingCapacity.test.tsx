import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { HCSF_MAX_DEBT_RATIO_PCT } from '@badlen/shared';
import { installLocalStorage } from '../../test/localStorage';
import { stubElementRect } from '../../test/rect';

installLocalStorage();

const i18n = (await import('../../i18n')).default;
await i18n.changeLanguage('fr');
const { BorrowingCapacity } = await import('./BorrowingCapacity');

stubElementRect(640, 256);

afterEach(() => {
  cleanup();
  localStorage.clear();
});

/**
 * The regulatory ceiling is one shared constant: the debt-service ratio is a field the
 * reader edits, so a note under the result that spelled the ceiling out contradicted the
 * field right above it whatever they typed.
 */
describe('BorrowingCapacity: the note and the field say the same rate', () => {
  const note = () => (screen.getByText(/Règle du HCSF/).textContent ?? '').replace(/\s/g, ' ');
  const ratioField = () => screen.getByLabelText(/Taux d'endettement max/) as HTMLInputElement;

  it('opens on the shared regulatory ceiling, and not on a literal', () => {
    render(<BorrowingCapacity />);
    expect(ratioField().value).toBe(String(HCSF_MAX_DEBT_RATIO_PCT));
    expect(note()).toContain(`${HCSF_MAX_DEBT_RATIO_PCT} % des revenus nets`);
  });

  it('follows the rate the reader typed', () => {
    render(<BorrowingCapacity />);
    fireEvent.change(ratioField(), { target: { value: '33' } });

    expect(ratioField().value).toBe('33');
    expect(note()).toContain('33 % des revenus nets');
    expect(note()).not.toContain('35 %');
  });
});

describe('BorrowingCapacity: the insurance is inside the ratio', () => {
  it('borrows what the instalment and its insurance together fit in', () => {
    render(<BorrowingCapacity />);
    expect((screen.getByLabelText(/Taux d'assurance/) as HTMLInputElement).value).toBe('0,15');
    expect(screen.getByText(/^147\s?700\s?€$/, { ignore: '.sr-only *' })).toBeTruthy();
  });
});

describe('BorrowingCapacity: the duration typed is the one priced', () => {
  it('prices 22 years at 22 years, not at the nearest bar', () => {
    render(<BorrowingCapacity />);
    fireEvent.change(screen.getByLabelText(/Durée/), { target: { value: '22' } });
    expect(screen.getAllByText(/Capacité d'emprunt sur 22 ans/).length).toBeGreaterThan(0);
    expect(screen.getByText(/^157\s?300\s?€$/, { ignore: '.sr-only *' })).toBeTruthy();
  });
});

/** A calculator plots what the reader just typed, so hiding amounts leaves its chart as legible as its fields. */
describe('BorrowingCapacity: the chart, to a screen reader', () => {
  it('says the capacity at every duration, amounts hidden or not', async () => {
    const { adoptServerPreferences } = await import('../../lib/preferences');
    const { PrivacyProvider } = await import('../../lib/privacy');
    adoptServerPreferences({ amountsHidden: true });
    render(
      <PrivacyProvider>
        <BorrowingCapacity />
      </PrivacyProvider>,
    );
    const table = screen.getByRole('table', { name: /, en chiffres$/ });
    expect(table.previousElementSibling!.textContent).toMatch(
      /^De \d[\d\s]*\s€ \(\d+ ans\) à \d[\d\s]*\s€ \(\d+ ans\)\.$/,
    );
    expect(table.textContent).not.toContain('montant masqué');
  });
});
