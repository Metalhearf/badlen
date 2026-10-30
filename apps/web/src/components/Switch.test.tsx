import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import { installLocalStorage } from '../test/localStorage';

installLocalStorage();

const { Switch } = await import('./ui');

/**
 * What the switch owes a reader who is not looking at it.
 *
 * The colours are audited next door in switchContrast.test.ts, against the stylesheet.
 * This file is about the other half: the element it is, the state it announces, and
 * the name it answers to.
 */
afterEach(cleanup);

describe("l'interrupteur", () => {
  it('announces itself as a switch and says its state', () => {
    render(<Switch checked={false} onChange={() => {}} label="Inscriptions" />);
    const sw = screen.getByRole('switch', { name: 'Inscriptions' });
    expect(sw).toHaveProperty('ariaChecked', 'false');

    cleanup();
    render(<Switch checked onChange={() => {}} label="Inscriptions" />);
    expect(screen.getByRole('switch', { name: 'Inscriptions' })).toHaveProperty(
      'ariaChecked',
      'true',
    );
  });

  it('is a button, which is what gives it Space and Enter', () => {
    // jsdom does not replay native keyboard activation, so the test holds the element
    // rather than the key: it is the browser that fires a `<button>` on Space and on
    // Enter, which is exactly why this is not a `<div>`.
    render(<Switch checked={false} onChange={() => {}} label="Inscriptions" />);
    const sw = screen.getByRole('switch');
    expect(sw.tagName).toBe('BUTTON');
    // With no `type`, a switch inside a form would submit it.
    expect(sw).toHaveProperty('type', 'button');
  });

  it('toggles towards the other state, never towards its own', () => {
    const onChange = vi.fn();
    render(<Switch checked onChange={onChange} label="Inscriptions" />);
    act(() => screen.getByRole('switch').click());
    expect(onChange).toHaveBeenCalledWith(false);
  });

  it('does not toggle while it is disabled', () => {
    const onChange = vi.fn();
    render(<Switch checked={false} onChange={onChange} disabled label="Inscriptions" />);
    act(() => screen.getByRole('switch').click());
    expect(onChange).not.toHaveBeenCalled();
  });

  it('paints the knob ring itself, or the stylesheet repaints it', () => {
    // index.css ends on an unlayered `* { border-color: var(--line) }`, and unlayered
    // beats every layered rule whatever its specificity, so `border-ink` never reaches
    // the knob and the off state falls far under its floor. An inline style goes in
    // front, and the value stays the token, so the ring follows the palette.
    render(<Switch checked={false} onChange={() => {}} label="Inscriptions" />);
    const knob = screen.getByRole('switch').firstElementChild as HTMLElement;
    expect(knob.style.borderColor).toBe('var(--ink)');
  });

  it("stays under the reader's finger while the request goes out", () => {
    // These settings save on the toggle, so callers close the switch for the length of
    // the round trip. With the native attribute the browser moves focus to <body> the
    // moment it appears, which sends a reader on the keyboard back to the top of the
    // page. Hence aria-disabled, which says the same thing without dislodging anybody.
    const { rerender } = render(
      <Switch checked={false} onChange={() => {}} label="Inscriptions" />,
    );
    const sw = screen.getByRole('switch') as HTMLButtonElement;
    act(() => sw.focus());

    rerender(<Switch checked={false} onChange={() => {}} disabled label="Inscriptions" />);
    expect(sw.getAttribute('aria-disabled')).toBe('true');
    expect(sw.disabled).toBe(false);
    expect(document.activeElement).toBe(sw);
  });

  it('takes its name from the title of the setting, and not from the state word', () => {
    // The visible word beside it is the state and not the name. Used as the name, a
    // screen reader would hear the state twice and the setting never.
    render(
      <>
        <h2 id="titre">Autoriser les inscriptions</h2>
        <Switch checked labelledBy="titre" onChange={() => {}} />
        <span aria-hidden>Activees</span>
      </>,
    );
    expect(screen.getByRole('switch', { name: 'Autoriser les inscriptions' })).toBeTruthy();
    expect(screen.queryByRole('switch', { name: /Activees/ })).toBeNull();
  });
});
