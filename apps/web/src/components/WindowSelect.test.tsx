import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import i18n from '../i18n';
import { WindowSelect } from './WindowSelect';

// A fixed "today", so the date under each name is asserted rather than observed.
const TODAY = new Date('2026-10-13T10:00:00.000Z');

describe('WindowSelect', () => {
  beforeAll(async () => {
    await i18n.changeLanguage('fr');
  });
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(TODAY);
  });
  afterEach(() => {
    vi.useRealTimers();
    cleanup();
  });

  const openedOn = (window: Parameters<typeof WindowSelect>[0]['window']) => {
    const onChange = vi.fn();
    render(<WindowSelect window={window} onChange={onChange} />);
    fireEvent.click(screen.getByRole('button', { name: 'Période affichée' }));
    return onChange;
  };

  it('says the period on screen without opening anything', () => {
    render(<WindowSelect window="3m" onChange={vi.fn()} />);
    expect(screen.getByRole('button', { name: 'Période affichée' }).textContent).toContain(
      '3 mois',
    );
  });

  it('names the ten and writes under each the date it reaches back to', () => {
    openedOn('1y');
    // The one fact a chip could never carry, and the reason the list is worth opening:
    // "3 ans" and "5 ans" are the same two words to a reader whose history starts in
    // 2024, and the date is what tells them which of the two is a different picture.
    // The longest window says it has no start rather than inventing one.
    expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual([
      '24 heuresdepuis le 12 oct. 2026',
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
    const onChange = openedOn('1y');
    fireEvent.click(screen.getByText('Depuis janvier'));
    expect(onChange).toHaveBeenCalledWith('ytd');
  });
});
