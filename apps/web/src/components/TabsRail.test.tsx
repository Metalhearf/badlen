import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { installLocalStorage } from '../test/localStorage';

installLocalStorage();

const { TabsRail } = await import('./ui');

const ITEMS = [
  { key: 'you', label: 'Vous', to: '/reglages', end: true },
  { key: 'appearance', label: 'Apparence', to: '/reglages/apparence' },
  { key: 'security', label: 'Sécurité', to: '/reglages/securite' },
];

function renderRail(at = '/reglages/apparence') {
  return render(
    <MemoryRouter initialEntries={[at]}>
      <TabsRail items={ITEMS} />
    </MemoryRouter>,
  );
}

/** A key press on whatever holds the focus, the way the browser delivers it. */
function press(key: string) {
  act(() => {
    document.activeElement?.dispatchEvent(
      new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }),
    );
  });
}

const focused = () => document.activeElement?.textContent;

/**
 * The arrow keys are the part of the ARIA tab pattern this project never had: the
 * horizontal bar declares role="tab" and moves no focus. The rail implements it, so
 * these are the cases that would silently go back to nothing.
 */
describe('the settings rail under the keyboard', () => {
  afterEach(cleanup);

  it('holds one tab stop, on the entry the reader is on', () => {
    renderRail();
    const tabs = screen.getAllByRole('tab');
    expect(tabs.map((el) => (el as HTMLAnchorElement).tabIndex)).toEqual([-1, 0, -1]);
  });

  it('moves the focus with the arrows, wrapping at both ends', () => {
    renderRail();
    screen.getByRole('tab', { name: 'Vous' }).focus();

    press('ArrowDown');
    expect(focused()).toBe('Apparence');
    press('ArrowDown');
    expect(focused()).toBe('Sécurité');
    // Past the last one comes the first one.
    press('ArrowDown');
    expect(focused()).toBe('Vous');
    press('ArrowUp');
    expect(focused()).toBe('Sécurité');
  });

  it('takes Left and Right too, for the grid it becomes on a phone', () => {
    renderRail();
    screen.getByRole('tab', { name: 'Vous' }).focus();

    press('ArrowRight');
    expect(focused()).toBe('Apparence');
    press('ArrowLeft');
    expect(focused()).toBe('Vous');
  });

  it('jumps to either end with Home and End', () => {
    renderRail();
    screen.getByRole('tab', { name: 'Apparence' }).focus();

    press('End');
    expect(focused()).toBe('Sécurité');
    press('Home');
    expect(focused()).toBe('Vous');
  });

  it('says which entry is selected, from the path alone', () => {
    renderRail('/reglages/securite');
    expect(screen.getByRole('tab', { name: 'Sécurité' })).toHaveProperty('ariaSelected', 'true');
    expect(screen.getByRole('tab', { name: 'Vous' })).toHaveProperty('ariaSelected', 'false');
  });

  it('does not count the landing entry as selected from one of its children', () => {
    // `end` on /reglages, or every other tab would be selected alongside it.
    renderRail('/reglages/apparence');
    expect(screen.getByRole('tab', { name: 'Vous' })).toHaveProperty('ariaSelected', 'false');
  });
});
