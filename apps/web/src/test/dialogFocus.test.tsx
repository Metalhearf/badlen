import { useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import '../i18n';
import { DialogShell, Select } from '../components/ui';

/**
 * What a modal dialog owes a visitor with no mouse, and a reader with typing in it.
 *
 * The `<dialog>` keeps `Tab` inside and the page inert on its own, which jsdom cannot
 * show; what the shell adds on top is asserted here: where the focus goes, which layer
 * `Escape` closes, and what it keeps once something has been typed.
 */
function Fixture() {
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState('a');
  const close = () => setOpen(false);
  return (
    <div>
      <button onClick={() => setOpen(true)}>Ouvrir</button>
      {open && (
        <DialogShell onClose={close} aria-label="La fenêtre">
          <div>
            <input aria-label="Un champ" />
            <Select
              value={picked}
              onChange={setPicked}
              ariaLabel="Catégorie"
              options={[
                { value: 'a', label: 'Alimentation' },
                { value: 'b', label: 'Bricolage' },
              ]}
            />
            <button onClick={close}>Annuler</button>
          </div>
        </DialogShell>
      )}
    </div>
  );
}

const openIt = () => {
  render(<Fixture />);
  const trigger = screen.getByRole('button', { name: 'Ouvrir' });
  trigger.focus();
  fireEvent.click(trigger);
  return trigger;
};
const dialog = () => screen.queryByRole('dialog', { name: 'La fenêtre' });
const escape = () => fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
const fill = () =>
  fireEvent.change(screen.getByLabelText('Un champ'), { target: { value: 'Loyer' } });
const clickBeside = () => {
  fireEvent.pointerDown(dialog()!);
  fireEvent.click(dialog()!);
};
const openTheList = () => fireEvent.click(screen.getByRole('button', { name: /, Catégorie$/ }));

describe('a modal dialog', () => {
  it('takes the focus itself when it opens, so its name is heard first', () => {
    openIt();
    expect(document.activeElement).toBe(dialog());
  });

  it('closes on Escape and hands the focus back to what opened it', () => {
    const trigger = openIt();
    // An Escape that cancels an IME composition belongs to the input method.
    fireEvent.keyDown(document.activeElement!, { key: 'Escape', isComposing: true });
    expect(dialog()).not.toBeNull();
    escape();
    expect(dialog()).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it('closes on a press beside the panel, and on the browser close request', () => {
    openIt();
    clickBeside();
    expect(dialog()).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Ouvrir' }));
    fireEvent(dialog()!, new Event('cancel', { cancelable: true }));
    expect(dialog()).toBeNull();
  });

  it('stays open on a press inside the panel', () => {
    openIt();
    fireEvent.pointerDown(screen.getByLabelText('Un champ'));
    fireEvent.click(screen.getByLabelText('Un champ'));
    expect(dialog()).not.toBeNull();
  });

  it('closes an open list on Escape and keeps itself and what was typed', () => {
    openIt();
    fill();
    openTheList();
    escape();
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(screen.getByLabelText('Un champ')).toHaveProperty('value', 'Loyer');
    expect(document.activeElement).toBe(screen.getByRole('button', { name: /, Catégorie$/ }));
  });

  describe('once something has been typed', () => {
    it('stays open on Escape and on a press beside it, with the text kept', () => {
      openIt();
      fill();
      escape();
      clickBeside();
      expect(screen.getByLabelText('Un champ')).toHaveProperty('value', 'Loyer');
    });

    it('still discards on its own Cancel', () => {
      openIt();
      fill();
      fireEvent.click(screen.getByRole('button', { name: 'Annuler' }));
      expect(dialog()).toBeNull();
    });
  });
});
