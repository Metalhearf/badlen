import { beforeAll, afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import i18n from '../../i18n';
import { installLocalStorage } from '../../test/localStorage';
import { installMatchMedia } from '../../test/matchMedia';
import { ThemeProvider } from '../../theme/ThemeProvider';
import { SKINS } from '../../theme/skins';
import { PreferencesCard } from './PreferencesTab';

installLocalStorage();
installMatchMedia();

/**
 * The palette row. Twelve labelled cards became twelve swatches to get the section
 * from about 450px down to 80, which only works if the name a card used to carry is
 * still reachable: as each button's accessible name, and on the line underneath for
 * whoever is looking rather than listening.
 */
const windowLabels = {
  '24h': '24h',
  '7d': '7j',
  '1m': '1m',
  '3m': '3m',
  ytd: 'YTD',
  '1y': '1a',
  all: 'Tout',
};

const mount = () =>
  render(
    <ThemeProvider>
      <PreferencesCard windowLabels={windowLabels as never} />
    </ThemeProvider>,
  );

beforeAll(async () => {
  await i18n.changeLanguage('fr');
});

afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.restoreAllMocks();
});

describe('PreferencesCard : la rangee de palettes', () => {
  it('rend une pastille par habillage, chacune nommee', () => {
    mount();
    for (const s of SKINS) {
      expect(screen.getByRole('button', { name: s.label })).toBeTruthy();
    }
    expect(SKINS).toHaveLength(12);
  });

  it('annonce l habillage courant par aria-pressed, et lui seul', () => {
    mount();
    const presses = SKINS.map((s) => screen.getByRole('button', { name: s.label })).filter(
      (b) => b.getAttribute('aria-pressed') === 'true',
    );
    expect(presses).toHaveLength(1);
  });

  it('nomme l habillage selectionne sous la rangee, sans survol', () => {
    mount();
    const actif = SKINS.map((s) => screen.getByRole('button', { name: s.label })).find(
      (b) => b.getAttribute('aria-pressed') === 'true',
    )!;
    // The line is a paragraph, not a button, so getByText finds the one occurrence
    // that is not an accessible name.
    expect(screen.getByText(actif.getAttribute('aria-label')!, { selector: 'p' })).toBeTruthy();
  });

  it('nomme la pastille survolee, puis revient a la selection', () => {
    mount();
    const cible = SKINS.find((s) => s.id === 'dracula')!;
    const bouton = screen.getByRole('button', { name: cible.label });

    fireEvent.mouseEnter(bouton);
    expect(screen.getByText(cible.label, { selector: 'p' })).toBeTruthy();

    // mouseLeave is on the row, not the swatch: that is what clears the name.
    fireEvent.mouseLeave(bouton.parentElement!);
    // Back to whichever one is selected, so the line is never blank.
    expect(screen.getByText(/\S/, { selector: 'p.h-4' })).toBeTruthy();
  });

  it('nomme aussi la pastille au clavier, par le focus', async () => {
    mount();
    const cible = SKINS.find((s) => s.id === 'nord')!;
    const bouton = screen.getByRole('button', { name: cible.label });
    await act(async () => {
      bouton.focus();
    });
    expect(screen.getByText(cible.label, { selector: 'p' })).toBeTruthy();
  });

  it('change d habillage au clic', () => {
    mount();
    const cible = SKINS.find((s) => s.id === 'gruvbox')!;
    const bouton = screen.getByRole('button', { name: cible.label });
    expect(bouton.getAttribute('aria-pressed')).toBe('false');

    fireEvent.click(bouton);
    expect(screen.getByRole('button', { name: cible.label }).getAttribute('aria-pressed')).toBe(
      'true',
    );
  });
});
