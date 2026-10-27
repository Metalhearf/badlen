import { useState } from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import i18n from '../i18n';
import { installLocalStorage } from '../test/localStorage';

installLocalStorage();

const { WindowSelect } = await import('./WindowSelect');
const { adoptServerPreferences } = await import('../lib/preferences');
const { overWindow } = await import('../lib/period');
type Period = import('../lib/period').Period;

// A fixed "today", so the date under each name is asserted rather than observed.
const TODAY = new Date('2026-10-13T10:00:00.000Z');

describe('WindowSelect', () => {
  beforeAll(async () => {
    await i18n.changeLanguage('fr');
  });
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(TODAY);
    adoptServerPreferences({ dateFormat: 'locale', lang: 'fr' });
  });
  afterEach(() => {
    vi.useRealTimers();
    cleanup();
  });

  /** The control as a page holds it: the period it is set to is the page's own state. */
  function Harness({ initial, seen }: { initial: Period; seen: Period[] }) {
    const [period, setPeriod] = useState(initial);
    return (
      <WindowSelect
        period={period}
        onChange={(p) => {
          seen.push(p);
          setPeriod(p);
        }}
      />
    );
  }

  const trigger = () => screen.getByRole('button', { name: /, Période affichée$/ });

  const openedOn = (initial: Period) => {
    const seen: Period[] = [];
    render(<Harness initial={initial} seen={seen} />);
    fireEvent.click(trigger());
    return seen;
  };

  /** The entry at the foot of the list, and the screen it opens. */
  const openDates = (initial: Period = overWindow('1y')) => {
    const seen = openedOn(initial);
    fireEvent.click(screen.getByRole('button', { name: 'Choisir les dates…' }));
    return seen;
  };

  const type = (label: string, text: string) =>
    fireEvent.change(screen.getByLabelText(label), { target: { value: text } });

  it('says the period on screen without opening anything', () => {
    render(<Harness initial={overWindow('3m')} seen={[]} />);
    expect(trigger().textContent).toContain('3 mois');
  });

  it('is named by the words it shows first, then by what it chooses', () => {
    render(<Harness initial={overWindow('3m')} seen={[]} />);
    expect(trigger().getAttribute('aria-label')).toBe('3 mois, Période affichée');
    cleanup();
    render(<Harness initial={{ kind: 'range', from: '2026-03-12', to: '2026-08-04' }} seen={[]} />);
    const { textContent } = trigger();
    expect(trigger().getAttribute('aria-label')).toBe(`${textContent}, Période affichée`);
  });

  it('names the ten and writes under each the date it reaches back to', () => {
    openedOn(overWindow('1y'));
    // The one fact a chip could never carry, and the reason the list is worth opening:
    // "3 ans" and "5 ans" are the same two words to a reader whose history starts in
    // 2024, and the date is what tells them which of the two is a different picture.
    // The longest window says it has no start rather than inventing one.
    expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual([
      '1 jourdepuis le 12 oct. 2026',
      '7 joursdepuis le 06 oct. 2026',
      '1 moisdepuis le 13 sept. 2026',
      '3 moisdepuis le 13 juil. 2026',
      'Depuis janvierdepuis le 01 janv. 2026',
      '1 andepuis le 13 oct. 2025',
      '2 ansdepuis le 13 oct. 2024',
      '3 ansdepuis le 13 oct. 2023',
      '5 ansdepuis le 13 oct. 2021',
      "Touttout l'historique",
    ]);
  });

  it('hands back the window that was picked', () => {
    const seen = openedOn(overWindow('1y'));
    fireEvent.click(screen.getByText('Depuis janvier'));
    expect(seen).toEqual([{ kind: 'window', window: 'ytd' }]);
  });

  /**
   * The rare answer, and the whole reason it is an entry rather than two boxes always on
   * screen: the ten shortcuts open exactly as they did, and the dates are one press away.
   */
  it('puts the two boxes in the panel in place of the list, and says so', () => {
    openDates();

    // The list is gone rather than pushed down, which is what makes the panel fit a
    // phone; what replaced it is announced, since nothing else on screen says the list
    // has been taken away.
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(screen.getByRole('status').textContent).toBe('Choisir les dates…');
    // And the focus is in the first box rather than left on an entry that no longer
    // exists, which would drop it to the body.
    expect(document.activeElement).toBe(screen.getByLabelText('Du'));
  });

  it('applies nothing until both ends are given', () => {
    const seen = openDates();
    const apply = () => screen.getByRole('button', { name: 'Appliquer' }) as HTMLButtonElement;

    expect(apply().disabled).toBe(true);
    type('Du', '12/03/2026');
    expect(apply().disabled).toBe(true);
    type('Au', '04/08/2026');
    expect(apply().disabled).toBe(false);
    expect(seen).toEqual([]);
  });

  it('refuses a period whose end precedes its start, in the words the operations list uses', () => {
    const seen = openDates();
    type('Du', '04/08/2026');
    type('Au', '12/03/2026');

    // Spoken as it appears, and not merely drawn in the ink of a refusal.
    const refusal = screen.getByRole('alert');
    expect(refusal.textContent).toBe(
      "La fin de la période précède son début\u202f: il n'existe aucun jour entre ces deux dates.",
    );
    expect((screen.getByRole('button', { name: 'Appliquer' }) as HTMLButtonElement).disabled).toBe(
      true,
    );
    expect(seen).toEqual([]);
  });

  it('hands back the two days, and reads them in the notation the reader chose', () => {
    const seen = openDates();
    type('Du', '12/03/2026');
    type('Au', '04/08/2026');
    fireEvent.click(screen.getByRole('button', { name: 'Appliquer' }));

    expect(seen).toEqual([{ kind: 'range', from: '2026-03-12', to: '2026-08-04' }]);
    // The panel closes on the plage, and the trigger reads it rather than a shortcut.
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(trigger().textContent).toContain('12 mars 2026 – 04 août 2026');

    adoptServerPreferences({ dateFormat: 'iso', lang: 'fr' });
    cleanup();
    render(<Harness initial={{ kind: 'range', from: '2026-03-12', to: '2026-08-04' }} seen={[]} />);
    expect(trigger().textContent).toContain('2026-03-12 – 2026-08-04');
  });

  it('comes back to the ten, which are still the ten', () => {
    openDates();
    fireEvent.click(screen.getByRole('button', { name: 'Les raccourcis' }));

    expect(screen.getAllByRole('option')).toHaveLength(10);
    expect(screen.queryByLabelText('Du')).toBeNull();
  });

  /**
   * A plage is no entry of the list, so the panel has no state to open on: it opens on
   * the shortcuts, where the way back to the dates is the entry at the foot, and the two
   * days are still in the boxes behind it.
   */
  it('reopens on the shortcuts over a plage, with the typed days still in the boxes', () => {
    openDates();
    type('Du', '12/03/2026');
    type('Au', '04/08/2026');
    fireEvent.click(screen.getByRole('button', { name: 'Appliquer' }));

    fireEvent.click(trigger());
    expect(screen.getAllByRole('option')).toHaveLength(10);
    // None of the ten is marked as the answer, because none of them is.
    expect(screen.getAllByRole('option').filter((o) => o.ariaSelected === 'true')).toEqual([]);

    fireEvent.click(screen.getByRole('button', { name: 'Choisir les dates…' }));
    expect((screen.getByLabelText('Du') as HTMLInputElement).value).toBe('12 mars 2026');
    expect((screen.getByLabelText('Au') as HTMLInputElement).value).toBe('04 août 2026');
  });
});
