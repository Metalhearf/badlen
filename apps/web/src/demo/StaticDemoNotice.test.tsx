import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import i18n from '../i18n';
import { installLocalStorage } from '../test/localStorage';

installLocalStorage();
const { StaticDemoNotice } = await import('./StaticDemoNotice');

beforeAll(async () => {
  await i18n.changeLanguage('fr');
});

afterEach(() => {
  cleanup();
  localStorage.clear();
});

/** A touch screen has no hover and no focus ring, so the press is the way in for everyone. */
describe('the static demo notice in the top bar', () => {
  it('opens on a press, closes on Escape, and carries the audience opt-out', async () => {
    render(<StaticDemoNotice />);
    const button = screen.getByRole('button', { name: /^Démo/ });
    const panel = () => document.getElementById(button.getAttribute('aria-controls')!);
    expect(panel()).toBeNull();

    await act(async () => {
      fireEvent.click(button);
    });
    expect(button.getAttribute('aria-expanded')).toBe('true');
    expect(panel()!.textContent).toContain(i18n.t('demo.localTitle'));

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: i18n.t('demo.countStop') }));
    });
    expect(localStorage.getItem('umami.disabled')).toBe('1');
    expect(screen.getByRole('button', { name: i18n.t('demo.countUndo') })).toBeTruthy();

    await act(async () => {
      fireEvent.keyDown(document, { key: 'Escape' });
    });
    expect(button.getAttribute('aria-expanded')).toBe('false');
    expect(panel()).toBeNull();
  });

  it('takes one word in the bar and says in three points what happens to the data', async () => {
    render(<StaticDemoNotice />);
    const button = screen.getByRole('button', { name: /^Démo/ });
    expect(button.textContent).toBe('Démo');

    await act(async () => {
      fireEvent.click(button);
    });
    const panel = document.getElementById(button.getAttribute('aria-controls')!)!;
    const points = within(panel)
      .getAllByRole('listitem')
      .map((li) => li.textContent);
    expect(points).toHaveLength(3);
    expect(points.join(' ')).toMatch(/anonyme et sans cookie/);
    expect(points.join(' ')).toMatch(/Umami/);
  });

  it('keeps open on a click the panel a mouse hover has already opened', async () => {
    render(<StaticDemoNotice />);
    const button = screen.getByRole('button', { name: /^Démo/ });
    await act(async () => {
      fireEvent.pointerEnter(button.parentElement!, { pointerType: 'mouse' });
    });
    expect(button.getAttribute('aria-expanded')).toBe('true');
    await act(async () => {
      fireEvent.click(button);
    });
    expect(button.getAttribute('aria-expanded')).toBe('true');
    await act(async () => {
      fireEvent.click(button);
    });
    expect(button.getAttribute('aria-expanded')).toBe('false');
  });

  it('starts over on the reset control: the tab forgets its id and the page reloads', async () => {
    const reload = vi.fn();
    const real = window.location;
    Object.defineProperty(window, 'location', { value: { ...real, reload }, configurable: true });
    sessionStorage.setItem('badlen-demo-tab', 'mine');
    try {
      render(<StaticDemoNotice />);
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: /^Démo/ }));
      });
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: i18n.t('demo.reset') }));
      });
      expect(sessionStorage.getItem('badlen-demo-tab')).toBeNull();
      expect(reload).toHaveBeenCalledOnce();
    } finally {
      Object.defineProperty(window, 'location', { value: real, configurable: true });
      sessionStorage.clear();
    }
  });
});
