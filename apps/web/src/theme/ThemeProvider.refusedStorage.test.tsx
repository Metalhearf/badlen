import { describe, expect, it } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import { installMatchMedia } from '../test/matchMedia';
import { refuseStorage } from '../test/localStorage';
import { reloadModuleGraph } from '../test/modules';

installMatchMedia(false);

/**
 * The store is refused before anything is imported, because the modules that read it do
 * so while they load: the preferences cache seeds itself at module scope and the theme
 * is read at the root of the tree, before a single node is drawn. A guard installed
 * later would prove nothing about either.
 */
refuseStorage();
// And a page load behind the refusal: the preferences cache seeds itself once, as it
// loads, so a copy another suite already filled would answer here with its values
// instead of the defaults a refused store leaves.
await reloadModuleGraph();

const { ThemeProvider, useTheme } = await import('./ThemeProvider');
const { readDateFormat, readDefaultWindow, readLangPref } = await import('../lib/preferences');
const { usePersistentState } = await import('../lib/usePersistentState');
const { DEFAULT_SKIN } = await import('./skins');

function Readout() {
  const { theme, mode, skin, setMode } = useTheme();
  const [note, setNote] = usePersistentState('badlen:outils:r72:rate', '4');
  return (
    <div>
      <p data-testid="theme">{`${theme}/${mode}/${skin}`}</p>
      <p data-testid="note">{note}</p>
      <button onClick={() => setMode('dark')}>go dark</button>
      <button onClick={() => setNote('7')}>set seven</button>
    </div>
  );
}

// Mounted per test: testing-library unmounts between them.
function mount() {
  render(
    <ThemeProvider>
      <Readout />
    </ThemeProvider>,
  );
}

/**
 * A browser that denies site data: private windows, a locked-down profile, Chrome with
 * cookies blocked. The access itself throws there, and `ThemeProvider` performed it
 * unguarded above everything else in `App.tsx`, so the whole interface came up blank on
 * a refusal that should have cost nothing but a remembered palette.
 */
describe('a browser that refuses local storage', () => {
  it('still renders the tree under the theme provider', () => {
    mount();
    expect(screen.getByTestId('theme').textContent).toBe(`light/system/${DEFAULT_SKIN}`);
  });

  it('still lets the reader choose, for the life of the page', () => {
    mount();
    act(() => screen.getByRole('button', { name: 'go dark' }).click());
    expect(screen.getByTestId('theme').textContent).toBe(`dark/dark/${DEFAULT_SKIN}`);

    act(() => screen.getByRole('button', { name: 'set seven' }).click());
    expect(screen.getByTestId('note').textContent).toBe('7');
  });

  it('answers every preference read with its default instead of throwing', () => {
    expect(readLangPref()).toBe('fr');
    expect(readDefaultWindow()).toBe('1y');
    expect(readDateFormat()).toBe('locale');
  });
});
