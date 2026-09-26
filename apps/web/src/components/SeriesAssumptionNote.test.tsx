import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import i18n from '../i18n';
import { SeriesAssumptionNote } from './SeriesAssumptionNote';

/**
 * The sentence that qualifies the oldest stretch of every curve. Before the first
 * stored point there is nothing to draw from, so the past is rebuilt: the price of
 * each day, and -- for want of a dated buy or sell lot, which nothing in the product
 * writes -- the quantity held today. Silence here reads as a wealth history the
 * reader never had, and the change pill measured from its left end reads years of
 * price appreciation as growth.
 */
describe('SeriesAssumptionNote', () => {
  beforeAll(async () => {
    await i18n.changeLanguage('fr');
  });
  afterEach(cleanup);

  it('stays quiet when the curve was really held', () => {
    render(<SeriesAssumptionNote assumption={null} />);
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('stays quiet on a book with no rebuilt point at all', () => {
    render(
      <SeriesAssumptionNote
        assumption={{ assumedPoints: 0, firstDate: '2025-01-31', lastDate: '2025-01-31' }}
      />,
    );
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('names the single point and its date in the singular', () => {
    render(
      <SeriesAssumptionNote
        assumption={{ assumedPoints: 1, firstDate: '2025-01-31', lastDate: '2025-01-31' }}
      />,
    );
    const note = screen.getByRole('status');
    expect(note.textContent).toContain('1 point reconstitué');
    // Date through the reader's own format preference, hence the short month.
    expect(note.textContent).toContain('31 janv. 2025');
    // Why it was rebuilt is behind the mark beside the sentence.
    expect(screen.getByLabelText(/faute de lot daté/)).toBeTruthy();
  });

  it('agrees in the plural and bounds the period', () => {
    render(
      <SeriesAssumptionNote
        assumption={{ assumedPoints: 48, firstDate: '2019-01-31', lastDate: '2022-12-31' }}
      />,
    );
    const note = screen.getByRole('status');
    expect(note.textContent).toContain('48 points reconstitués');
    expect(note.textContent).toContain('31 janv. 2019');
    expect(note.textContent).toContain('31 déc. 2022');
  });

  it('says it in English', async () => {
    await i18n.changeLanguage('en');
    render(
      <SeriesAssumptionNote
        assumption={{ assumedPoints: 2, firstDate: '2019-01-31', lastDate: '2019-02-28' }}
      />,
    );
    const note = screen.getByRole('status');
    expect(note.textContent).toContain('2 points rebuilt');
    expect(screen.getByLabelText(/for want of a dated lot/)).toBeTruthy();
  });

  it('speaks in the quiet ink, and not in the alarm one', () => {
    // A reservation about days already past can never be acted upon and will never
    // go away: in the alarm ink it would be a permanent alarm, which is the surest
    // way to teach the reader to stop reading it.
    render(
      <SeriesAssumptionNote
        assumption={{ assumedPoints: 3, firstDate: '2019-01-31', lastDate: '2019-03-31' }}
      />,
    );
    const note = screen.getByRole('status');
    expect(note.className).toContain('text-ink-soft');
    expect(note.getAttribute('role')).not.toBe('alert');
  });
});
