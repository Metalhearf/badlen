import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { installLocalStorage } from '../test/localStorage';

installLocalStorage();

const { TabsBar, TabsRail } = await import('./ui');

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

/** The arrow keys of the ARIA tab pattern, the cases that would silently go back to nothing. */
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

/**
 * The two places where a border colour is the whole point, and where a Tailwind utility
 * could not carry it: `index.css` closes with an unlayered `* { border-color: var(--line) }`
 * that beats every layered one. Both asked with a utility and got a plain `--line` box,
 * so the spinner turned as a closed circle with nothing in it to see move, and the chosen
 * tab stayed shut off from the panel it opens onto. `borderColour.test.ts` holds the rule
 * itself; these two are what a reader would have noticed.
 */
describe('the borders that carry a meaning', () => {
  it('leaves the spinning ring open at the top, in the current ink', async () => {
    const { Spinner } = await import('./ui');
    // `aria-hidden`, so it answers no role query: the spinner is a picture of waiting,
    // and the control it sits in is what says so.
    const { container } = render(<Spinner />);
    const ring = container.firstElementChild as HTMLElement;
    expect(ring.style.borderTopColor).toBe('transparent');
    expect(ring.style.borderRightColor).toBe('currentcolor');
    expect(ring.style.borderBottomColor).toBe('currentcolor');
    expect(ring.style.borderLeftColor).toBe('currentcolor');
    // Not a utility, which is what the unlayered rule would have overruled.
    expect(ring.className).not.toMatch(/border-(current|t-transparent)/);
  });

  it('opens the chosen tab onto its panel from the folder width up', async () => {
    const { TabsBar } = await import('./ui');
    render(
      <TabsBar
        items={[
          { key: 'a', label: 'Actifs' },
          { key: 'b', label: 'Opérations' },
        ]}
        active="a"
      />,
    );
    const chosen = screen.getByRole('tab', { name: 'Actifs' });
    expect(chosen.className).toContain('tab-seam');
    expect(screen.getByRole('tab', { name: 'Opérations' }).className).not.toContain('tab-seam');
  });
});

describe('the folder tabs under the keyboard', () => {
  afterEach(cleanup);

  it('hold one tab stop and move with the arrows', () => {
    render(
      <MemoryRouter initialEntries={['/reglages/apparence']}>
        <TabsBar items={ITEMS} />
      </MemoryRouter>,
    );
    const tabs = screen.getAllByRole('tab');
    expect(tabs.map((el) => (el as HTMLAnchorElement).tabIndex)).toEqual([-1, 0, -1]);
    tabs[1]!.focus();
    press('ArrowRight');
    expect(focused()).toBe('Sécurité');
    press('ArrowLeft');
    press('ArrowLeft');
    expect(focused()).toBe('Vous');
  });
});
