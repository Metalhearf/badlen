import { useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { useDialogFocus } from '../lib/useDialogFocus';
import { DialogShell, Select } from '../components/ui';

/**
 * What a modal dialog owes a visitor with no mouse, held here so it stays owed.
 *
 * A panel that does none of this leaves focus on the button behind the backdrop, lets
 * the first `Tab` walk into the page it is covering, ignores `Escape`, and on closing
 * drops focus on `<body>` so the next `Tab` restarts at the top of the document. The
 * overlay sweep (`tools/dialogs.mjs`) is what finds those in a real browser.
 *
 * Two halves, and both are needed. The behaviour is asserted against a dialog written
 * here, since jsdom moves focus and dispatches keys, and the sources are then read to
 * check that every panel carrying `role="dialog"` uses the hook. A hook nobody calls
 * passes every behavioural test ever written about it.
 */
function Fixture({ withCloser = true }: { withCloser?: boolean }) {
  const [open, setOpen] = useState(false);
  const panel = useDialogFocus<HTMLDivElement>(() => setOpen(false));
  return (
    <div>
      <button onClick={() => setOpen(true)}>Ouvrir</button>
      <button>Derrière</button>
      {open && (
        <div ref={panel} role="dialog" aria-modal="true" aria-label="La fenêtre">
          <input aria-label="Un champ" />
          {withCloser && <button onClick={() => setOpen(false)}>Annuler</button>}
        </div>
      )}
    </div>
  );
}

/** A dialog with a dropdown list in it, which is every form dialog of this app. */
function WithAList() {
  const [open, setOpen] = useState(true);
  const [typed, setTyped] = useState('');
  const [picked, setPicked] = useState('a');
  const panel = useDialogFocus<HTMLDivElement>(() => setOpen(false));
  if (!open) return <button>Ouvrir</button>;
  return (
    <div ref={panel} role="dialog" aria-modal="true" aria-label="La fenêtre">
      <input aria-label="Un champ" value={typed} onChange={(e) => setTyped(e.target.value)} />
      <Select
        value={picked}
        onChange={setPicked}
        ariaLabel="Catégorie"
        options={[
          { value: 'a', label: 'Alimentation' },
          { value: 'b', label: 'Bricolage' },
        ]}
      />
    </div>
  );
}

/** A form dialog on the shell every dialog of the app stands on. */
function OnTheShell() {
  const [open, setOpen] = useState(true);
  const close = () => setOpen(false);
  const panel = useDialogFocus<HTMLDivElement>(close);
  if (!open) return <p>Fermée</p>;
  return (
    <DialogShell onClose={close}>
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-label="La fenêtre"
        onClick={(e) => e.stopPropagation()}
      >
        <input aria-label="Un champ" />
        <button onClick={close}>Annuler</button>
      </div>
    </DialogShell>
  );
}

describe('a modal dialog and the keyboard', () => {
  const openIt = () => {
    const trigger = screen.getByRole('button', { name: 'Ouvrir' });
    trigger.focus();
    fireEvent.click(trigger);
    return trigger;
  };

  it('takes focus when it opens, so the next Tab is inside it', () => {
    render(<Fixture />);
    openIt();
    const dialog = screen.getByRole('dialog');
    expect(document.activeElement).toBe(dialog);
    // The panel itself rather than its first control: the reader hears the name of what
    // opened, and nothing in a form is pre-selected. It needs a tabindex to hold focus,
    // and the hook writes it so that no caller can forget it.
    expect(dialog.getAttribute('tabindex')).toBe('-1');
  });

  it('keeps Tab inside it, in both directions', () => {
    render(<Fixture />);
    openIt();
    const dialog = screen.getByRole('dialog');
    const field = screen.getByLabelText('Un champ');
    const cancel = screen.getByRole('button', { name: 'Annuler' });

    // Only the edges of the cycle are the hook's business, and only they are testable
    // here: between two controls it lets the browser walk, and jsdom does not walk. What
    // the hook owns is every move that would leave the dialog.
    //
    // From the panel, forwards to the first control and backwards to the last.
    fireEvent.keyDown(document.activeElement!, { key: 'Tab' });
    expect(document.activeElement).toBe(field);
    fireEvent.keyDown(dialog, { key: 'Tab', shiftKey: true });
    expect(document.activeElement).toBe(cancel);
    // Past the last one is the first one again, and never the page behind.
    fireEvent.keyDown(document.activeElement!, { key: 'Tab' });
    expect(document.activeElement).toBe(field);
    // And before the first one is the last one.
    fireEvent.keyDown(document.activeElement!, { key: 'Tab', shiftKey: true });
    expect(document.activeElement).toBe(cancel);
    expect(dialog.contains(document.activeElement)).toBe(true);
  });

  it('brings a stray focus back in rather than letting it wander', () => {
    render(<Fixture />);
    openIt();
    // Something outside took focus while the dialog was open: the next Tab is still the
    // dialog's, because the listener is on the document and not on the panel.
    screen.getByRole('button', { name: 'Derrière' }).focus();
    fireEvent.keyDown(document.activeElement!, { key: 'Tab' });
    expect(screen.getByRole('dialog').contains(document.activeElement)).toBe(true);
  });

  it('closes on Escape and hands focus back to what opened it', () => {
    render(<Fixture />);
    const trigger = openIt();
    // An Escape that cancels an IME composition belongs to the input method.
    fireEvent.keyDown(document.activeElement!, { key: 'Escape', isComposing: true });
    expect(screen.getByRole('dialog')).toBeTruthy();
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it('hands focus back when it is closed by a control inside it', () => {
    render(<Fixture />);
    const trigger = openIt();
    fireEvent.click(screen.getByRole('button', { name: 'Annuler' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it('holds focus even with nothing focusable inside it', () => {
    render(<Fixture withCloser={false} />);
    openIt();
    const dialog = screen.getByRole('dialog');
    const field = screen.getByLabelText('Un champ');
    fireEvent.keyDown(document.activeElement!, { key: 'Tab' });
    expect(document.activeElement).toBe(field);
    fireEvent.keyDown(document.activeElement!, { key: 'Tab' });
    expect(dialog.contains(document.activeElement)).toBe(true);
  });

  /**
   * `Escape` dismisses one layer, and a list open inside a dialog is a layer.
   *
   * It used to take both. The hook listens on the document in the capture phase, which is
   * ahead of anything a dropdown could do about its own key, so pressing `Escape` to put
   * away a list of a hundred and ten categories closed the whole form with everything
   * typed into it and no confirmation. `useEscapeLayer` puts the list in the same stack
   * the dialogs queue in, where the top one answers and the ones under it do not.
   */
  describe('Escape, when something is open inside the dialog', () => {
    const openTheList = () => {
      fireEvent.click(screen.getByRole('button', { name: /, Catégorie$/ }));
      expect(screen.getByRole('listbox')).toBeTruthy();
    };

    it('closes the list, keeps the dialog and everything typed in it', () => {
      render(<WithAList />);
      fireEvent.change(screen.getByLabelText('Un champ'), { target: { value: '-99,99' } });
      openTheList();

      fireEvent.keyDown(document.activeElement!, { key: 'Escape' });

      expect(screen.queryByRole('listbox')).toBeNull();
      expect(screen.getByRole('dialog')).toBeTruthy();
      expect(screen.getByLabelText('Un champ')).toHaveProperty('value', '-99,99');
      // And the focus is back on what opened the list, not on the body.
      expect(document.activeElement).toBe(screen.getByRole('button', { name: /, Catégorie$/ }));
    });

    it('closes the dialog on the next Escape, the list being gone', () => {
      render(<WithAList />);
      openTheList();
      fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
      fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
      expect(screen.queryByRole('dialog')).toBeNull();
    });

    it('still closes the dialog when no list is open', () => {
      render(<WithAList />);
      fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
      expect(screen.queryByRole('dialog')).toBeNull();
    });

    it('leaves Tab to the dialog while the list is open', () => {
      render(<WithAList />);
      openTheList();
      // The list is above the dialog in the stack, but the focus cycle is the dialog's:
      // a Tab from outside comes back in rather than walking into the page behind.
      document.body.focus();
      fireEvent.keyDown(document.body, { key: 'Tab' });
      expect(screen.getByRole('dialog').contains(document.activeElement)).toBe(true);
    });
  });

  describe('what was typed, when the dialog is dismissed', () => {
    const fill = () =>
      fireEvent.change(screen.getByLabelText('Un champ'), { target: { value: 'Loyer' } });
    const backdrop = () => screen.getByRole('dialog').closest('[data-dialog-shell]')!;

    it('closes on Escape while nothing has been typed', () => {
      render(<OnTheShell />);
      fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
      expect(screen.queryByRole('dialog')).toBeNull();
    });

    it('closes on a click beside it while nothing has been typed', () => {
      render(<OnTheShell />);
      fireEvent.click(backdrop());
      expect(screen.queryByRole('dialog')).toBeNull();
    });

    it('stays open on Escape once something has been typed, with the text kept', () => {
      render(<OnTheShell />);
      fill();
      fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
      expect(screen.getByLabelText('Un champ')).toHaveProperty('value', 'Loyer');
    });

    it('stays open on a click beside it once something has been typed', () => {
      render(<OnTheShell />);
      fill();
      fireEvent.click(backdrop());
      expect(screen.getByLabelText('Un champ')).toHaveProperty('value', 'Loyer');
    });

    it('still discards on its own Cancel', () => {
      render(<OnTheShell />);
      fill();
      fireEvent.click(screen.getByRole('button', { name: 'Annuler' }));
      expect(screen.queryByRole('dialog')).toBeNull();
    });
  });
});
