import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import i18n from '../i18n';
import { installLocalStorage } from '../test/localStorage';
import { focusable, reachable } from '../test/inert';

installLocalStorage();

let isDemo = false;
const { stubSession } = await import('../test/doubles/auth');
stubSession(() => ({ user: { username: 'ada', isDemo } }));
const { DemoLock } = await import('./DemoLock');

function mount() {
  return render(
    <DemoLock>
      <label htmlFor="who">Nom</label>
      <input id="who" defaultValue="ada" />
      <button>Enregistrer</button>
    </DemoLock>,
  );
}

afterEach(() => {
  cleanup();
  isDemo = false;
});

/**
 * The two halves of the treatment, and the reason the second one is the one worth a
 * test.
 *
 * The blur and the hatch are a picture. A picture disables nothing: the field under it
 * still takes Tab, still takes typing, and still throws it away at a server that was
 * always going to refuse, with the explanation drawn on top of the field where a reader
 * on the keyboard has no reason to look. So what is anchored here is that the subtree is
 * `inert`, which is what actually takes it out of the tab order.
 *
 * jsdom does not implement `inert`: `focus()` inside an `inert` div still moves
 * `document.activeElement`. So the attribute is what is read here, and a real Chromium
 * pressing Tab is the other half of the proof.
 */
describe('DemoLock', () => {
  it('renders its children and nothing else for an ordinary account', () => {
    const { container } = mount();
    expect(container.querySelector('[inert]')).toBeNull();
    expect(screen.queryByText(i18n.t('demoLock.note'))).toBeNull();
    expect(reachable(container)).toEqual(focusable(container));
  });

  it('keeps the controls legible and takes them out of the tab order in the demo', () => {
    isDemo = true;
    const { container } = mount();

    // Still there, still readable: the veil exists so that a visitor weighing a
    // self-hosted install can see what the feature is.
    expect(screen.getByRole('button', { name: 'Enregistrer' })).toBeTruthy();
    expect(screen.getByLabelText('Nom')).toBeTruthy();

    // And out of reach: two focusable things in the card, neither of them reachable. The
    // third is the chip's Show anyway, which unlocks nothing.
    expect(focusable(container)).toHaveLength(3);
    expect(reachable(container)).toEqual([]);
  });

  it('says why, in a marker a screen reader reaches before the veil', () => {
    isDemo = true;
    const { container } = mount();

    const note = screen.getByText(i18n.t('demoLock.note'));
    expect(note.getAttribute('role')).toBe('status');
    // Outside the inert subtree, or it would be the one thing an assistive technology
    // cannot hear on a card it can hear nothing else of.
    expect(note.closest('[inert]')).toBeNull();
    // And before it in reading order.
    const veil = container.querySelector('[inert]')!;
    expect(note.compareDocumentPosition(veil) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('hides the hatch from assistive technology and from the pointer', () => {
    isDemo = true;
    const { container } = mount();
    const hatch = container.querySelector('.demo-lock-hatch')!;
    expect(hatch.getAttribute('aria-hidden')).toBe('true');
    expect(hatch.className).toContain('pointer-events-none');
  });

  it('lifts the veil to read by, and leaves every control out of reach', async () => {
    isDemo = true;
    const { container } = mount();

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: i18n.t('demoLock.show') }));
    });

    expect(container.querySelector('.demo-lock-hatch')).toBeNull();
    expect(container.querySelector('[inert]')!.className).not.toContain('blur');
    expect(reachable(container)).toEqual([]);
    const note = screen.getByText(i18n.t('demoLock.readOnly'));
    expect(note.getAttribute('role')).toBe('status');
    expect(note.parentElement).toBe(document.activeElement);
  });
});
