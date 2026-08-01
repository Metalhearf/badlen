import { beforeAll, afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import i18n from '../../i18n';
import { installLocalStorage } from '../../test/localStorage';
import { installMatchMedia } from '../../test/matchMedia';
import { ThemeProvider } from '../../theme/ThemeProvider';
import { SKINS } from '../../theme/skins';
import { PreferencesCard } from './PreferencesTab';

installLocalStorage();
installMatchMedia();

/**
 * The palette picker. Twelve labelled cards became twelve swatches, and now one labelled
 * dropdown whose entries read "Palette <Name>". A native select cannot show the colours,
 * which is the accepted cost: choosing applies the palette at once, so the preview is
 * the application itself. What the tests hold onto is that every palette is reachable by
 * its name, that the appearance (light / dark) stays a separate control, and that the
 * choice is written to the preferences store that follows the account.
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

const picker = () => screen.getByLabelText('Thème') as HTMLSelectElement;

beforeAll(async () => {
  await i18n.changeLanguage('fr');
});

afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.restoreAllMocks();
});

describe('PreferencesCard : la liste des palettes', () => {
  it('est une liste deroulante nommee par le libelle visible du reglage', () => {
    mount();
    const select = picker();
    expect(select.tagName).toBe('SELECT');
    // The visible label is the accessible name, so clicking the text focuses the
    // control rather than the label being decoration next to it.
    expect(document.querySelector(`label[for="${select.id}"]`)?.textContent).toBe('Thème');
  });

  it('offre une entree par habillage, chacune lue « Palette <Nom> »', () => {
    mount();
    const select = picker();
    expect(select.options).toHaveLength(SKINS.length);
    expect(SKINS).toHaveLength(12);
    for (const s of SKINS) {
      expect(screen.getByRole('option', { name: `Palette ${s.label}` })).toBeTruthy();
    }
  });

  it('affiche l habillage courant comme valeur choisie', () => {
    mount();
    expect(picker().value).toBe('badlen');
    expect(document.documentElement.getAttribute('data-skin')).toBe('badlen');
  });

  it('applique la palette aussitot choisie, ce qui remplace l apercu', () => {
    mount();
    fireEvent.change(picker(), { target: { value: 'gruvbox' } });

    expect(picker().value).toBe('gruvbox');
    // Applied on the document, which is what makes a colourless list acceptable.
    expect(document.documentElement.getAttribute('data-skin')).toBe('gruvbox');
    // And cached under the key the preferences store syncs to the account.
    expect(localStorage.getItem('badlen-skin')).toBe('gruvbox');
  });

  it('laisse le clair / sombre distinct de la palette', () => {
    mount();
    fireEvent.change(picker(), { target: { value: 'nord' } });
    fireEvent.click(screen.getByRole('button', { name: 'Sombre' }));

    // Two attributes, two preferences: switching one leaves the other alone.
    expect(document.documentElement.getAttribute('data-skin')).toBe('nord');
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
    expect(localStorage.getItem('badlen-theme-mode')).toBe('dark');

    fireEvent.change(picker(), { target: { value: 'dracula' } });
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
    expect(picker().value).toBe('dracula');
  });

  it('nomme les entrees en anglais aussi', async () => {
    await i18n.changeLanguage('en');
    mount();
    expect(screen.getByLabelText('Theme')).toBeTruthy();
    expect(screen.getByRole('option', { name: 'Palette Tokyo Night' })).toBeTruthy();
    await i18n.changeLanguage('fr');
  });
});
