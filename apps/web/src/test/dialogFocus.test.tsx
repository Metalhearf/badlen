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
 * `Escape` closes, and the question asked before typing is thrown away.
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
            <button data-dismiss>Fermer</button>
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

  describe('pulled down by its grip, as a phone sheet', () => {
    const pull = (by: number) => {
      const grip = dialog()!.firstElementChild!.firstElementChild!;
      fireEvent.pointerDown(grip, { clientY: 100 });
      fireEvent.pointerMove(grip, { clientY: 100 + by });
      fireEvent.pointerUp(grip, { clientY: 100 + by });
    };

    it('closes past a third of its height', () => {
      const trigger = openIt();
      pull(240);
      expect(dialog()).toBeNull();
      expect(document.activeElement).toBe(trigger);
    });

    it('stays for a press that does not pull', () => {
      openIt();
      pull(0);
      expect(dialog()).not.toBeNull();
    });

    it('asks first once something has been typed', () => {
      openIt();
      fill();
      pull(240);
      expect(screen.getByRole('dialog', { name: 'Abandonner la saisie ?' })).not.toBeNull();
    });
  });

  describe('once something has been typed', () => {
    const discard = () => screen.queryByRole('dialog', { name: 'Abandonner la saisie ?' });

    it('asks before Escape throws it away, and keeps it on Reprendre', () => {
      openIt();
      fill();
      escape();
      expect(discard()).not.toBeNull();
      fireEvent.click(screen.getByRole('button', { name: 'Reprendre la saisie' }));
      expect(discard()).toBeNull();
      expect(screen.getByLabelText('Un champ')).toHaveProperty('value', 'Loyer');
    });

    it('closes the question alone on a second Escape', () => {
      openIt();
      fill();
      escape();
      escape();
      expect(discard()).toBeNull();
      expect(dialog()).not.toBeNull();
    });

    it('asks before a press beside it, and closes everything on Abandonner', () => {
      const trigger = openIt();
      fill();
      clickBeside();
      fireEvent.click(screen.getByRole('button', { name: 'Abandonner' }));
      expect(dialog()).toBeNull();
      expect(document.activeElement).toBe(trigger);
    });

    it('counts a choice in a list as typing', () => {
      openIt();
      // The first touch is what the form is compared against.
      fireEvent.pointerDown(screen.getByRole('button', { name: /, Catégorie$/ }));
      openTheList();
      fireEvent.click(screen.getByRole('option', { name: 'Bricolage' }));
      escape();
      expect(discard()).not.toBeNull();
    });

    it('does not ask once the field holds what it held at first', () => {
      openIt();
      const field = screen.getByLabelText('Un champ');
      fireEvent.keyDown(field, { key: 'L' });
      fireEvent.change(field, { target: { value: 'L' } });
      fireEvent.change(field, { target: { value: '' } });
      escape();
      expect(dialog()).toBeNull();
    });

    it('asks before its close button throws it away', () => {
      openIt();
      fill();
      fireEvent.click(screen.getByRole('button', { name: 'Fermer' }));
      expect(discard()).not.toBeNull();
    });

    it('still discards on its own Cancel', () => {
      openIt();
      fill();
      fireEvent.click(screen.getByRole('button', { name: 'Annuler' }));
      expect(dialog()).toBeNull();
    });
  });
});
