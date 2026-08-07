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
 * The picker opened and closed correctly and never set anything: a pointer click on an
 * option closed the panel from the label's own click handler, React took the input out
 * of the document while that click was still being dispatched, and the `change` the
 * selection was waiting on was then emitted, if at all, on a node the group could no
 * longer hear. Measured in Chromium on 2026-08-07: the radio's `checked` flipped, no
 * `change` listener fired at all, and the trigger still said `Icône : aucune` after
 * five presses.
 *
 * So these tests read the trigger, not the radios. The radio's own visual state is
 * exactly what fooled the reader who reported this: it looked chosen inside the panel
 * and did not survive the panel closing. The trigger's name is what the form keeps.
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
 * Three things here are the test, and none of them is decoration.
 *
 * It clicks the label, because that is where a reader's pointer lands. Clicking the
 * radio instead hands React one native click to read both the label's `onClick` and the
 * group's `onChange` out of, and the failure disappears entirely.
 *
 * It cancels the label's forward to the input, and that is the part that makes jsdom
 * honest. A browser makes two events out of this gesture: the label's click, and then
 * the click the label's activation sends to the input. Chromium runs the first to
 * completion, so React unmounts the panel before the second is dispatched, and the
 * second then lands on a node React no longer knows: measured in Chromium, the radio's
 * `checked` flipped on a detached input and not one `change` listener fired, not on the
 * input and not at the document. jsdom instead nests the second inside the first, which
 * leaves React an unbroken tree and quietly repairs the bug. So the forward is cancelled
 * and only the browser's first half is delivered, because that first half is the only
 * half the group ever hears.
 *
 * And `detail` is 1: 0 is what a browser sends for an arrow key, and the picker parts
 * the two on it, so a click that leaves `detail` alone walks the keyboard path while
 * looking like a mouse.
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
    expect(trigger().getAttribute('aria-label')).toBe('Icône : aucune');

    fireEvent.click(trigger());
    expect(trigger()).toHaveProperty('ariaExpanded', 'true');
    expect(options()).toHaveLength(20);

    // The third mark of the grid, the way the report walked it.
    clickWithPointer(screen.getByRole('radio', { name: 'Parasol' }));

    expect(trigger()).toHaveProperty('ariaExpanded', 'false');
    expect(trigger().getAttribute('aria-label')).toBe('Icône : Parasol');
  });

  it('changes the icon on a second choice', () => {
    render(<Harness />);
    fireEvent.click(trigger());
    clickWithPointer(screen.getByRole('radio', { name: 'Parasol' }));
    expect(trigger().getAttribute('aria-label')).toBe('Icône : Parasol');

    fireEvent.click(trigger());
    clickWithPointer(screen.getByRole('radio', { name: 'Courses' }));
    expect(trigger().getAttribute('aria-label')).toBe('Icône : Courses');
  });

  it('shows the mark an existing goal already wears', () => {
    render(<Harness initial="Plane" />);
    expect(trigger().getAttribute('aria-label')).toBe('Icône : Avion');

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
    expect(trigger().getAttribute('aria-label')).toBe('Icône : Voiture');

    fireEvent.keyDown(screen.getByRole('radio', { name: 'Voiture' }), { key: 'Enter' });
    expect(trigger()).toHaveProperty('ariaExpanded', 'false');
    expect(trigger().getAttribute('aria-label')).toBe('Icône : Voiture');
    expect(document.activeElement).toBe(trigger());
  });

  it('closes on Escape without changing the mark, and hands the focus back', () => {
    render(<Harness initial="Plane" />);
    fireEvent.click(trigger());
    fireEvent.keyDown(window, { key: 'Escape' });

    expect(trigger()).toHaveProperty('ariaExpanded', 'false');
    expect(trigger().getAttribute('aria-label')).toBe('Icône : Avion');
    expect(document.activeElement).toBe(trigger());
  });

  it('says what it opens, and only while it is open', () => {
    render(<Harness />);
    expect(trigger().getAttribute('aria-controls')).toBeNull();

    fireEvent.click(trigger());
    const controls = trigger().getAttribute('aria-controls');
    expect(controls).toBeTruthy();
    expect(document.getElementById(controls as string)).not.toBeNull();

    // The square is a disclosure: its own press closes what it opened. In a browser
    // the outside-click backdrop used to sit over it, so this press landed on the
    // backdrop instead; the trigger now carries the z-index that keeps it reachable.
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
