import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { useDialogFocus } from '../lib/useDialogFocus';

/**
 * What a modal dialog owes a visitor with no mouse, held here so it stays owed.
 *
 * The four facts below were all false in this app until the overlay sweep
 * (`tools/dialogs.mjs`) opened its eight dialogs and pressed keys at them: focus stayed on
 * the button behind the backdrop, the first `Tab` walked into the page the dialog was
 * covering, `Escape` did nothing, and closing dropped focus on `<body>` so the next `Tab`
 * restarted at the top of the document.
 *
 * Two halves, and both are needed. The behaviour is asserted against a dialog written here
 * — jsdom moves focus and dispatches keys, which is all this needs — and the sources are
 * then read to check that every panel carrying `role="dialog"` uses the hook. A hook
 * nobody calls passes every behavioural test ever written about it.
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
});

describe('every panel that says it is a dialog', () => {
  const root = join(__dirname, '..');
  const sources: string[] = [];
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir)) {
      const path = join(dir, entry);
      if (statSync(path).isDirectory()) walk(path);
      else if (path.endsWith('.tsx') && !path.includes('.test.')) sources.push(path);
    }
  };
  walk(root);

  /**
   * A panel is a `role="dialog"` in the markup; the hook is what gives it its keyboard.
   *
   * Read off disk rather than rendered because the eight of them live behind eight
   * different pieces of state, and a test that has to reach each one through its screen
   * is a test that stops covering the ninth the day it is written.
   */
  const withDialogs = sources.filter((path) =>
    readFileSync(path, 'utf8').includes('role="dialog"'),
  );

  it('there are dialogs to check', () => {
    expect(withDialogs.length).toBeGreaterThanOrEqual(8);
  });

  it.each(withDialogs.map((p) => [p.slice(root.length + 1), p] as const))(
    '%s asks useDialogFocus for its keyboard',
    (_name, path) => {
      const source = readFileSync(path, 'utf8');
      expect(source).toContain('useDialogFocus');
      // The ref has to be on the panel and not on the backdrop around it: the backdrop is
      // what the click-outside handler owns, and a focus trap over the whole screen traps
      // nothing.
      expect(source).toMatch(/ref=\{panel\}\s*\n\s*role="dialog"/);
    },
  );

  it('names every one of them, because an unnamed dialog is announced as a group', () => {
    for (const path of withDialogs) {
      const source = readFileSync(path, 'utf8');
      const named = /role="dialog"[\s\S]{0,200}?aria-label(?:ledby)?=/.test(source);
      expect(named, `${path.slice(root.length + 1)} has a dialog with no accessible name`).toBe(
        true,
      );
    }
  });
});
