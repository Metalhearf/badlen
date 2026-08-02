import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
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
 * The palette picker: the row reads Palette [preview] [list], left to right. The list
 * stays a native select, because keyboard, the platform picker on a phone and screen
 * reader support all come free with it, and the colours it cannot show are drawn beside it.
 *
 * What the tests hold onto is that every palette is reachable by its proper noun alone,
 * that the preview follows the selection and asks the stylesheet for its colours rather
 * than carrying any, that it stays out of the accessibility tree, that the appearance
 * (light / dark) stays a separate control, and that the choice is written to the
 * preferences store that follows the account.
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

const picker = () => screen.getByLabelText('Palette') as HTMLSelectElement;
const preview = () => screen.getByTestId('skin-preview');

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
    expect(document.querySelector(`label[for="${select.id}"]`)?.textContent).toBe('Palette');
  });

  it('offre une entree par habillage, nommee par son seul nom propre', () => {
    mount();
    const select = picker();
    expect(select.options).toHaveLength(SKINS.length);
    expect(SKINS).toHaveLength(12);
    for (const s of SKINS) {
      // The row's label already says these are palettes; the word in front of each
      // name only repeated it twelve times.
      expect(screen.getByRole('option', { name: s.label })).toBeTruthy();
    }
    expect(screen.queryByRole('option', { name: /^Palette / })).toBeNull();
  });

  it('affiche l habillage courant comme valeur choisie', () => {
    mount();
    expect(picker().value).toBe('badlen');
    expect(document.documentElement.getAttribute('data-skin')).toBe('badlen');
  });

  it('applique la palette aussitot choisie', () => {
    mount();
    fireEvent.change(picker(), { target: { value: 'gruvbox' } });

    expect(picker().value).toBe('gruvbox');
    // Applied on the document, so the whole interface repaints behind the list.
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
    expect(screen.getByLabelText('Palette')).toBeTruthy();
    expect(screen.getByRole('option', { name: 'Tokyo Night' })).toBeTruthy();
    expect(screen.queryByRole('option', { name: /^Palette / })).toBeNull();
    await i18n.changeLanguage('fr');
  });
});

describe('PreferencesCard : l apercu de la palette', () => {
  it('suit la selection', () => {
    mount();
    fireEvent.change(picker(), { target: { value: 'gruvbox' } });
    expect(preview().getAttribute('data-skin')).toBe('gruvbox');

    fireEvent.change(picker(), { target: { value: 'nord' } });
    expect(preview().getAttribute('data-skin')).toBe('nord');
  });

  it('suit le clair / sombre en cours, dans les deux sens', () => {
    mount();
    fireEvent.click(screen.getByRole('button', { name: 'Clair' }));
    expect(preview().getAttribute('data-theme')).toBe('light');

    // The point of the preview is to show what the reader is about to see, and a
    // reader in dark saw twelve white boxes. Both attributes on the box, so the
    // palette's block for the appearance in force paints it.
    fireEvent.click(screen.getByRole('button', { name: 'Sombre' }));
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
    expect(preview().getAttribute('data-theme')).toBe('dark');

    // And back, without leaving the page.
    fireEvent.click(screen.getByRole('button', { name: 'Clair' }));
    expect(preview().getAttribute('data-theme')).toBe('light');
  });

  it('montre la paire de polarite : un gain et une perte', () => {
    mount();
    // The red is the colour a palette gets wrong, so the preview carries one. No
    // label beside either: the sign and the token say everything a swatch can.
    const loss = preview().querySelector('.text-negative');
    expect(loss?.textContent).toMatch(/^-1,8/);
    expect(preview().querySelector('.text-positive')?.textContent).toMatch(/^\+7,4/);
  });

  it('n ajoute rien a ce qui est annonce : le select reste le seul controle', () => {
    mount();
    expect(preview().getAttribute('aria-hidden')).toBe('true');
    // One control on the row, and it is the list. A drawing of colours has nothing
    // to say to a reader who cannot see it.
    expect(preview().querySelector('button, a, [role]')).toBeNull();
  });

  it('demande ses couleurs a la feuille de style, et n en porte aucune', () => {
    // The defect this closes: a table of hex values copied out of index.css, which
    // goes stale the first time a palette is touched. Every colour in the preview is
    // a token read through the cascade, so there is nothing here to drift.
    const source = readFileSync(resolve(process.cwd(), 'src/pages/settings/PreferencesTab.tsx'), {
      encoding: 'utf8',
    });
    expect(source).not.toMatch(/#[0-9a-f]{3,8}\b/i);
    // The curve draws with the accent, the token `NetWorthChartCard` draws its own with,
    // since this box is that card in miniature. Which token it is, and whether it clears
    // 3:1 on every palette, is measured in `skinPreviewContrast.test.ts` rather than
    // pinned here: this assertion only says the colour is asked of the stylesheet.
    expect(source).toContain("style={{ stroke: 'var(--brand)' }}");
  });
});
