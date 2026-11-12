import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import i18n from '../i18n';
import { installLocalStorage } from '../test/localStorage';

installLocalStorage();

const { post, ApiError } = await import('../test/doubles/api');
const { AliveLink, RelativeConfirm, RelativeDossier } = await import('./RelayPages');

let root: HTMLElement;
const button = (label: string) =>
  [...root.querySelectorAll('button')].find((b) => b.textContent?.trim() === label)!;
const label = (key: string) => i18n.t(`settings:${key}`);
const mount = (page: ReactNode, at: string) =>
  act(async () => {
    root = render(<MemoryRouter initialEntries={[at]}>{page}</MemoryRouter>).container;
  });

describe("the relay's pages", () => {
  beforeEach(async () => {
    post.mockReset();
    await act(() => i18n.changeLanguage('fr'));
  });
  afterEach(cleanup);

  it('counts a sign of life only when the button is pressed, never on opening', async () => {
    await mount(<AliveLink />, '/signe-de-vie?jeton=abc');
    expect(post).not.toHaveBeenCalled();
    await act(async () => button(label('relayPage.aliveButton')).click());
    expect(post).toHaveBeenCalledWith('/hand-over/alive/link', { token: 'abc' });
    expect(root.textContent).toContain(label('relayPage.aliveDone'));
  });

  it('keeps the focus on Decline while the answer is sent', async () => {
    post.mockReturnValue(new Promise(() => {}));
    await mount(<RelativeConfirm />, '/relais/confirmer?jeton=abc');
    const decline = button(label('relayPage.declineButton'));
    await act(async () => decline.click());
    expect(decline.disabled).toBe(false);
    expect(decline.getAttribute('aria-disabled')).toBe('true');
  });

  it('asks for the code, and says so when it is not the right one', async () => {
    post.mockImplementation(async (path: string) => {
      if (path === '/hand-over/dossier')
        return { holder: 'Bill Lionnaire', until: '2027-04-18', needsCode: true };
      throw new ApiError(401, "Ce code n'ouvre pas le dossier.", {});
    });
    await mount(<RelativeDossier />, '/proche/dossier?jeton=xyz');
    expect(root.textContent).toContain('Par Bill Lionnaire');

    await act(async () => {
      const box = root.querySelector<HTMLInputElement>('#dossier-code')!;
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(box, 'AAAA');
      box.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () => button(label('relayPage.download')).click());
    expect(post).toHaveBeenLastCalledWith('/hand-over/dossier/letter', {
      token: 'xyz',
      code: 'AAAA',
    });
    expect(root.querySelector('[role=alert]')!.textContent).toBe("Ce code n'ouvre pas le dossier.");
  });
});
