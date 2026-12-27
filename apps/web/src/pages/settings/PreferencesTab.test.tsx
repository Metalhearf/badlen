import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeAll, afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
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

describe('PreferencesCard: the list of palettes', () => {
  it("is a dropdown named by the setting's own visible label", () => {
    mount();
    const select = picker();
    expect(select.tagName).toBe('SELECT');
    // The visible label is the accessible name, so clicking the text focuses the
    // control rather than the label being decoration next to it.
    expect(document.querySelector(`label[for="${select.id}"]`)?.textContent).toBe('Palette');
  });

  it('offers one entry per skin, named by its proper noun alone', () => {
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

  it('shows the current skin as the chosen value', () => {
    mount();
    expect(picker().value).toBe('tokyo-night');
    expect(document.documentElement.getAttribute('data-skin')).toBe('tokyo-night');
  });

  it('applies the palette as soon as it is chosen', () => {
    mount();
    fireEvent.change(picker(), { target: { value: 'gruvbox' } });

    expect(picker().value).toBe('gruvbox');
    // Applied on the document, so the whole interface repaints behind the list.
    expect(document.documentElement.getAttribute('data-skin')).toBe('gruvbox');
    // And cached under the key the preferences store syncs to the account.
    expect(localStorage.getItem('badlen-skin')).toBe('gruvbox');
  });

  it('keeps light and dark apart from the palette', () => {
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

  it('names the entries in English too', async () => {
    await i18n.changeLanguage('en');
    mount();
    expect(screen.getByLabelText('Palette')).toBeTruthy();
    expect(screen.getByRole('option', { name: 'Tokyo Night' })).toBeTruthy();
    expect(screen.queryByRole('option', { name: /^Palette / })).toBeNull();
  });
});

describe('PreferencesCard: the palette preview', () => {
  it('follows the selection', () => {
    mount();
    fireEvent.change(picker(), { target: { value: 'gruvbox' } });
    expect(preview().getAttribute('data-skin')).toBe('gruvbox');

    fireEvent.change(picker(), { target: { value: 'nord' } });
    expect(preview().getAttribute('data-skin')).toBe('nord');
  });

  it('follows the current appearance, in both directions', () => {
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

  it('shows the polarity pair: a gain and a loss', () => {
    mount();
    // The red is the colour a palette gets wrong, so the preview carries one. No
    // label beside either: the sign and the token say everything a swatch can.
    const loss = preview().querySelector('.text-negative');
    expect(loss?.textContent).toMatch(/^-1,8/);
    expect(preview().querySelector('.text-positive')?.textContent).toMatch(/^\+7,4/);
  });

  it('adds nothing to what is announced: the select stays the only control', () => {
    mount();
    expect(preview().getAttribute('aria-hidden')).toBe('true');
    // One control on the row, and it is the list. A drawing of colours has nothing
    // to say to a reader who cannot see it.
    expect(preview().querySelector('button, a, [role]')).toBeNull();
  });

  it('asks the stylesheet for its colours, and carries none of its own', () => {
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

describe('PreferencesCard: colour-blind mode', () => {
  const toggle = () => screen.getByRole('switch', { name: 'Mode daltonien' });
  const vision = () =>
    screen.getByRole('combobox', { name: 'Mode daltonien' }) as HTMLSelectElement;

  it('starts off, with no list and no override on the document', () => {
    mount();
    expect(toggle().getAttribute('aria-checked')).toBe('false');
    expect(screen.queryByRole('combobox', { name: 'Mode daltonien' })).toBeNull();
    // No attribute at all, so no `[data-vision]` block of index.css can match.
    expect(document.documentElement.hasAttribute('data-vision')).toBe(false);
    expect(preview().hasAttribute('data-vision')).toBe(false);
  });

  it('turns on at deuteranopia and names the three modes by their deficiency', () => {
    mount();
    fireEvent.click(toggle());
    expect(vision().value).toBe('deutan');
    expect([...vision().options].map((o) => o.textContent)).toEqual([
      'Protanopie',
      'Deutéranopie',
      'Tritanopie',
    ]);
  });

  it('shows a stored mode as on, with that mode selected', () => {
    mount();
    fireEvent.click(toggle());
    fireEvent.change(vision(), { target: { value: 'tritan' } });
    cleanup();
    mount();
    expect(toggle().getAttribute('aria-checked')).toBe('true');
    expect(vision().value).toBe('tritan');
  });

  it('applies the override to the document and the palette preview, and takes it back', () => {
    mount();
    fireEvent.click(toggle());
    fireEvent.change(vision(), { target: { value: 'protan' } });
    expect(document.documentElement.getAttribute('data-vision')).toBe('protan');
    expect(preview().getAttribute('data-vision')).toBe('protan');
    expect(localStorage.getItem('badlen-color-vision')).toBe('protan');

    fireEvent.click(toggle());
    expect(document.documentElement.hasAttribute('data-vision')).toBe(false);
    expect(localStorage.getItem('badlen-color-vision')).toBe('theme');
  });

  it('draws the nine families beside the list, out of the accessibility tree', () => {
    mount();
    fireEvent.click(toggle());
    const strip = screen.getByTestId('vision-preview');
    expect(strip.getAttribute('aria-hidden')).toBe('true');
    expect(strip.children).toHaveLength(9);
  });
});

describe('PreferencesCard: the gradient row', () => {
  it("sits right under Palette, defaults to none and lists the four choices in the reader's language", () => {
    mount();
    const paletteRow = picker().closest('div.flex-col > *')!;
    expect(
      paletteRow.nextElementSibling!.contains(screen.getByRole('button', { name: /Dégradé/ })),
    ).toBe(true);
    expect(screen.getByRole('button', { name: 'Aucun, Dégradé' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Dégradé/ }));
    expect(
      within(screen.getByRole('listbox'))
        .getAllByRole('option')
        .map((o) => o.textContent),
    ).toEqual(['Aucun', 'Arc de lumière', 'Ruban et grain', 'Satin']);
  });

  it('stores the choice as an account preference', () => {
    mount();
    fireEvent.click(screen.getByRole('button', { name: /Dégradé/ }));
    fireEvent.click(screen.getByRole('option', { name: 'Ruban et grain' }));
    expect(localStorage.getItem('badlen-gradient')).toBe('ribbon');
  });
});
