import { useState } from 'react';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { installLocalStorage } from '../../test/localStorage';
import type { GoalIcon } from './goalIcons';

installLocalStorage();

const i18n = (await import('../../i18n')).default;
const { IconPicker } = await import('./IconPicker');

/**
 * The mark a goal wears, and the gesture that sets it.
 *
 * A picker can open and close correctly and set nothing at all: if a pointer click on an
 * option closes the panel from the label's own click handler, React takes the input out of
 * the document while that click is still being dispatched, and the `change` the selection
 * waits on is then emitted, if at all, on a node the group can no longer hear. Measured in
 * Chromium: the radio's `checked` flips, no `change` listener fires at all, and the trigger
 * still says `Icône : aucune` after five presses.
 *
 * So these tests read the trigger, not the radios. The radio's own visual state is exactly
 * what hides that failure: it looks chosen inside the panel and does not survive the panel
 * closing. The trigger's name is what the form keeps.
 */
function Harness({ initial = null }: { initial?: string | null }) {
  const [icon, setIcon] = useState<string | null>(initial);
  return <IconPicker value={icon} onChange={(name: GoalIcon) => setIcon(name)} />;
}

const trigger = () => screen.getByRole('button', { name: /Icône/ });
const options = () => screen.getAllByRole('radio') as HTMLInputElement[];

/**
 * A press a pointer really made, delivered the way Chromium delivers it.
 *
 * It clicks the label, because that is where a reader's pointer lands: clicking the radio
 * instead hands React one native click to read both handlers out of, and the failure
 * disappears entirely.
 *
 * It cancels the label's forward to the input, which is what makes jsdom honest. A browser
 * makes two events out of this gesture, runs the first to completion, and React unmounts
 * the panel before the second is dispatched, so the second lands on a node React no
 * longer knows and no `change` fires at all. jsdom instead nests the second inside the
 * first, which leaves React an unbroken tree and quietly repairs the bug.
 *
 * And `detail` is 1: 0 is what a browser sends for an arrow key, and the picker parts the
 * two on it.
 */
const clickWithPointer = (radio: HTMLInputElement) => {
  const label = radio.closest('label') as HTMLLabelElement;
  const cancelForward = (e: Event) => e.preventDefault();
  label.addEventListener('click', cancelForward);
  fireEvent.click(label, { detail: 1 });
  label.removeEventListener('click', cancelForward);
};

describe('choosing the mark a goal wears', () => {
  beforeAll(async () => {
    await i18n.changeLanguage('fr');
  });
  afterEach(cleanup);

  it('sets the icon on a pointer click, and the trigger says which', () => {
    render(<Harness />);
    expect(trigger()).toHaveProperty('ariaExpanded', 'false');
    expect(trigger().getAttribute('aria-label')).toBe('Icône\u202f: aucune');

    fireEvent.click(trigger());
    expect(trigger()).toHaveProperty('ariaExpanded', 'true');
    expect(options()).toHaveLength(20);

    // The third mark of the grid, the way the report walked it.
    clickWithPointer(screen.getByRole('radio', { name: 'Parasol' }));

    expect(trigger()).toHaveProperty('ariaExpanded', 'false');
    expect(trigger().getAttribute('aria-label')).toBe('Icône\u202f: Parasol');
  });

  it('changes the icon on a second choice', () => {
    render(<Harness />);
    fireEvent.click(trigger());
    clickWithPointer(screen.getByRole('radio', { name: 'Parasol' }));
    expect(trigger().getAttribute('aria-label')).toBe('Icône\u202f: Parasol');

    fireEvent.click(trigger());
    clickWithPointer(screen.getByRole('radio', { name: 'Courses' }));
    expect(trigger().getAttribute('aria-label')).toBe('Icône\u202f: Courses');
  });

  it('shows the mark an existing goal already wears', () => {
    render(<Harness initial="Plane" />);
    expect(trigger().getAttribute('aria-label')).toBe('Icône\u202f: Avion');

    fireEvent.click(trigger());
    const chosen = options().filter((r) => r.checked);
    expect(chosen).toHaveLength(1);
    expect(chosen[0]?.value).toBe('Plane');
  });

  it('opens on the chosen mark, so the arrow keys start from the reader', () => {
    render(<Harness initial="Plane" />);
    fireEvent.click(trigger());
    expect((document.activeElement as HTMLInputElement).value).toBe('Plane');
  });

  it('lets an arrow walk without closing, and sets what Enter lands on', () => {
    render(<Harness />);
    fireEvent.click(trigger());

    // jsdom does not walk a radio group itself, so this is what the browser sends for
    // an arrow: the next radio is checked and clicked with `detail` at 0. The panel
    // has to stay open, or the walk would end on its first step.
    fireEvent.click(screen.getByRole('radio', { name: 'Voiture' }), { detail: 0 });
    expect(trigger()).toHaveProperty('ariaExpanded', 'true');
    expect(trigger().getAttribute('aria-label')).toBe('Icône\u202f: Voiture');

    fireEvent.keyDown(screen.getByRole('radio', { name: 'Voiture' }), { key: 'Enter' });
    expect(trigger()).toHaveProperty('ariaExpanded', 'false');
    expect(trigger().getAttribute('aria-label')).toBe('Icône\u202f: Voiture');
    expect(document.activeElement).toBe(trigger());
  });

  it('closes on Escape without changing the mark, and hands the focus back', () => {
    render(<Harness initial="Plane" />);
    fireEvent.click(trigger());
    // On the focused element and not on `window`, which is where this used to be sent:
    // a key the browser emits starts at the focused node and reaches `window` last,
    // through `document`, where the dialogs' own listener answers first. A test that
    // skipped straight to `window` was the only reader this panel's own listener ever
    // had, and that is how `Escape` in an open picker came to close the goal dialog
    // around it with everything typed into it.
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });

    expect(trigger()).toHaveProperty('ariaExpanded', 'false');
    expect(trigger().getAttribute('aria-label')).toBe('Icône\u202f: Avion');
    expect(document.activeElement).toBe(trigger());
  });

  it('says what it opens, and only while it is open', () => {
    render(<Harness />);
    expect(trigger().getAttribute('aria-controls')).toBeNull();

    fireEvent.click(trigger());
    const controls = trigger().getAttribute('aria-controls');
    expect(controls).toBeTruthy();
    expect(document.getElementById(controls as string)).not.toBeNull();

    // The square is a disclosure: its own press closes what it opened. In a browser the
    // outside-click backdrop would sit over it and take this press, so the trigger carries
    // the z-index that keeps it reachable.
    fireEvent.click(trigger());
    expect(trigger()).toHaveProperty('ariaExpanded', 'false');
    expect(screen.queryAllByRole('radio')).toHaveLength(0);
  });

  it('keeps the twenty marks in one five by four grid, each named', () => {
    render(<Harness />);
    fireEvent.click(trigger());
    const grid = options()[0]?.closest('.grid');
    expect(grid?.className).toContain('grid-cols-5');
    for (const name of ['Maison', 'Parasol', 'Épargne']) {
      expect(screen.getByRole('radio', { name })).toBeDefined();
    }
  });
});
