import { describe, expect, it } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import { installMatchMedia } from '../test/matchMedia';
import { ThemeProvider, useTheme } from './ThemeProvider';

/**
 * What the browser paints that this app does not: the native controls, the scrollbars,
 * the caret, the wash the password manager fills a field with. All of them follow
 * `color-scheme`, and with none declared they stay light on a dark page.
 *
 * It cannot be a `prefers-color-scheme` query: a reader here picks the appearance in
 * Settings, independently of the system, so the declaration has to follow the theme the
 * provider resolved and not the one the operating system asks for. Both halves below.
 */
const system = installMatchMedia(false);

function Readout() {
  const { theme, setMode } = useTheme();
  return (
    <div>
      <p data-testid="theme">{theme}</p>
      <button onClick={() => setMode('light')}>rester clair</button>
      <button onClick={() => setMode('system')}>suivre le système</button>
    </div>
  );
}

function mount() {
  render(
    <ThemeProvider>
      <Readout />
    </ThemeProvider>,
  );
}

const declared = () => document.documentElement.style.colorScheme;

describe('color-scheme on the document', () => {
  it('follows the system appearance while the reader follows it', () => {
    mount();
    expect(declared()).toBe('light');
    act(() => system.emit(true));
    expect(screen.getByTestId('theme').textContent).toBe('dark');
    expect(declared()).toBe('dark');
  });

  it('follows the reader once they have chosen, against the system', () => {
    mount();
    act(() => screen.getByRole('button', { name: 'rester clair' }).click());
    act(() => system.emit(true));
    expect(declared()).toBe('light');

    act(() => screen.getByRole('button', { name: 'suivre le système' }).click());
    expect(declared()).toBe('dark');
  });
});

describe('theme-color', () => {
  it("wears the page's ground, in every meta, once the theme is applied", () => {
    const style = document.createElement('style');
    style.textContent = ":root { --paper: #e1e2e7 } [data-theme='dark'] { --paper: #1a1b26 }";
    document.head.append(style);
    for (const media of ['light', 'dark']) {
      const meta = document.createElement('meta');
      meta.name = 'theme-color';
      meta.media = `(prefers-color-scheme: ${media})`;
      document.head.append(meta);
    }
    const worn = () =>
      [...document.querySelectorAll('meta[name="theme-color"]')].map((m) =>
        m.getAttribute('content'),
      );

    mount();
    act(() => screen.getByRole('button', { name: 'rester clair' }).click());
    expect(worn()).toEqual(['#e1e2e7', '#e1e2e7']);
    act(() => screen.getByRole('button', { name: 'suivre le système' }).click());
    act(() => system.emit(true));
    expect(worn()).toEqual(['#1a1b26', '#1a1b26']);
  });
});
