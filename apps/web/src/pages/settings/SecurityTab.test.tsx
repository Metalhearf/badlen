import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import i18n from '../../i18n';
import { installLocalStorage } from '../../test/localStorage';
import { asRead } from '../../test/text';
import { reachable } from '../../test/inert';
import { formatDate } from '../../lib/preferences';

installLocalStorage();

const { get, post, ApiError } = await import('../../test/doubles/api');

// Which account is reading. Mutable, because the whole point of the demonstration test
// below is that one component answers two ways.
let isDemo = false;
const { stubSession } = await import('../../test/doubles/auth');
stubSession(() => ({ user: { username: 'ada', isDemo } }));
// Imported after the mocks so the component picks them up.
const { SecurityTab } = await import('./SecurityTab');

const SETUP = {
  otpauthUrl: 'otpauth://totp/badlen',
  secret: 'ABCDEF',
  qrDataUrl: 'data:image/png;base64,AAA',
};
const FIRST_CODE = 'aaaa-1111';
const CODES = [FIRST_CODE, 'bbbb-2222'];

let enabled = false;
// What GET /auth/2fa/status answers about the stored secret. False is the account
// restored under another SECRET_ENCRYPTION_KEY: the row is there and nothing can
// open it, so no code the reader can be shown will ever be accepted.
let secretReadable = true;

function mount() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <SecurityTab />
    </QueryClientProvider>,
  );
}

/** Walk the setup up to a filled-in 6-digit code, ready to be confirmed. */
async function reachCodeEntry() {
  mount();
  await screen.findByRole('button', { name: i18n.t('settings:twoFactor.enable') });
  await act(async () => {
    screen.getByRole('button', { name: i18n.t('settings:twoFactor.enable') }).click();
  });
  const input = await screen.findByLabelText(i18n.t('settings:twoFactor.codeLabel'));
  const password = screen.getByLabelText(i18n.t('settings:profile.currentPassword'));
  await act(async () => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
    setter?.call(input, '123456');
    input.dispatchEvent(new Event('input', { bubbles: true }));
    setter?.call(password, 'secret');
    password.dispatchEvent(new Event('input', { bubbles: true }));
  });
  return input as HTMLInputElement;
}

const confirmCode = async () =>
  act(async () => {
    screen.getByRole('button', { name: i18n.t('settings:twoFactor.confirm') }).click();
  });

describe('SecurityTab two-factor flow', () => {
  beforeEach(async () => {
    enabled = false;
    secretReadable = true;
    isDemo = false;
    get.mockReset();
    post.mockReset();
    get.mockImplementation((path: string) =>
      path === '/auth/sessions'
        ? Promise.resolve([])
        : Promise.resolve({ enabled, recoveryCodesLeft: enabled ? 2 : 0, secretReadable }),
    );
    await act(() => i18n.changeLanguage('fr'));
  });

  afterEach(cleanup);

  it('wears the same code dressing as the sign-in page', async () => {
    post.mockImplementation(() => Promise.resolve(SETUP));
    const input = await reachCodeEntry();
    expect(input.className).toContain('field-code');
    // A field the browser would remember is a field offering spent codes.
    expect(input.hasAttribute('name')).toBe(false);
  });

  it('states in words that the code was accepted and 2FA is on', async () => {
    post.mockImplementation((path: string) => {
      if (path === '/auth/2fa/setup') return Promise.resolve(SETUP);
      enabled = true;
      return Promise.resolve({ recoveryCodes: CODES });
    });

    await reachCodeEntry();
    await confirmCode();

    const status = await screen.findByRole('status');
    expect(status.textContent).toContain(i18n.t('settings:twoFactor.enableConfirmed'));
  });

  it('shows the rejection next to the input, keeping the code retryable', async () => {
    post.mockImplementation((path: string) => {
      if (path === '/auth/2fa/setup') return Promise.resolve(SETUP);
      return Promise.reject(new ApiError(400, 'Code invalide'));
    });

    const input = await reachCodeEntry();
    await confirmCode();

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('Code invalide');
    // Associated with the field it judges, not floating at the foot of the card.
    expect(input.getAttribute('aria-describedby')).toBe(alert.id);
    expect(input.getAttribute('aria-invalid')).toBe('true');
    // The setup is still on screen and the typed code survived, so a retry is one
    // edit away rather than a restart.
    expect(input.value).toBe('123456');
    expect(screen.getByRole('button', { name: i18n.t('settings:twoFactor.confirm') })).toBeTruthy();
  });

  it('is confirmed by Enter in the code', async () => {
    post.mockImplementation((path: string) =>
      Promise.resolve(path === '/auth/2fa/setup' ? SETUP : { recoveryCodes: CODES }),
    );
    const input = await reachCodeEntry();
    expect(input.form).not.toBeNull();
    await act(async () => input.form!.requestSubmit());
    expect(post).toHaveBeenCalledWith('/auth/2fa/enable', { code: '123456', password: 'secret' });
  });

  // A short code used to grey the button out, with nothing saying why: the field's own
  // six-digit pattern is what refuses it now, at the field.
  it('keeps the button lit on a short code and lets the field refuse it', async () => {
    post.mockImplementation(() => Promise.resolve(SETUP));
    const input = await reachCodeEntry();
    fireEvent.change(input, { target: { value: '123' } });
    const confirm = screen.getByRole('button', { name: i18n.t('settings:twoFactor.confirm') });
    expect(confirm.hasAttribute('disabled')).toBe(false);
    await confirmCode();
    expect(post).not.toHaveBeenCalledWith('/auth/2fa/enable', expect.anything());
    expect(input.validity.patternMismatch).toBe(true);
  });

  it('needs a deliberate acknowledgement before the codes box closes', async () => {
    post.mockImplementation((path: string) => {
      if (path === '/auth/2fa/setup') return Promise.resolve(SETUP);
      enabled = true;
      return Promise.resolve({ recoveryCodes: CODES });
    });

    await reachCodeEntry();
    await confirmCode();
    await screen.findByText(FIRST_CODE);

    const ack = screen.getByRole('button', { name: i18n.t('settings:recoveryBox.saved') });
    expect((ack as HTMLButtonElement).disabled).toBe(true);
    await act(async () => ack.click());
    // Still there: a disabled primary button must not close a one-time screen.
    expect(screen.getByText(FIRST_CODE)).toBeTruthy();

    const box = screen.getByRole('checkbox') as HTMLInputElement;
    await act(async () => box.click());
    expect((ack as HTMLButtonElement).disabled).toBe(false);
    await act(async () => ack.click());

    await waitFor(() => expect(screen.queryByText(FIRST_CODE)).toBeNull());
  });

  /**
   * The account restored under another SECRET_ENCRYPTION_KEY. Its authenticator is
   * fine and its codes are right; the secret this instance holds is what cannot be
   * opened, so a code field shown here would be a field no answer could satisfy.
   */
  describe('when the stored secret can no longer be opened', () => {
    beforeEach(() => {
      enabled = true;
      secretReadable = false;
    });

    const openDisable = async () => {
      mount();
      const button = await screen.findByRole('button', {
        name: i18n.t('settings:twoFactor.disable'),
      });
      await act(async () => button.click());
    };

    it('says so on arrival, before anything is clicked', async () => {
      mount();
      expect(await screen.findByText(asRead(i18n.t('settings:twoFactor.secretLost')))).toBeTruthy();
    });

    it('asks for the password instead of a code, and sends that', async () => {
      post.mockImplementation(() => {
        enabled = false;
        secretReadable = true;
        return Promise.resolve({ ok: true });
      });
      await openDisable();

      // The code field is gone, because no code could ever be right here.
      expect(screen.queryByLabelText(i18n.t('settings:twoFactor.disableCodeLabel'))).toBeNull();
      const field = screen.getByLabelText(
        i18n.t('settings:twoFactor.disablePasswordLabel'),
      ) as HTMLInputElement;
      expect(field.type).toBe('password');

      const confirm = screen.getByRole('button', {
        name: i18n.t('settings:twoFactor.confirmDisable'),
      }) as HTMLButtonElement;
      // Nothing typed, nothing sent, and the button stays lit to let the field say so.
      expect(confirm.disabled).toBe(false);
      await act(async () => confirm.click());
      expect(post).not.toHaveBeenCalled();
      expect(field.validity.valueMissing).toBe(true);

      await act(async () => {
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
        setter?.call(field, 'correct-horse-battery-staple');
        field.dispatchEvent(new Event('input', { bubbles: true }));
      });
      await act(async () => confirm.click());

      expect(post).toHaveBeenCalledWith('/auth/2fa/disable', {
        password: 'correct-horse-battery-staple',
      });
    });

    it('shows the refusal the server sends against the field it judges', async () => {
      post.mockImplementation(() => Promise.reject(new ApiError(401, 'Mot de passe incorrect')));
      await openDisable();

      const field = screen.getByLabelText(i18n.t('settings:twoFactor.disablePasswordLabel'));
      await act(async () => {
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
        setter?.call(field, 'wrong');
        field.dispatchEvent(new Event('input', { bubbles: true }));
      });
      await act(async () => {
        screen.getByRole('button', { name: i18n.t('settings:twoFactor.confirmDisable') }).click();
      });

      const alert = await screen.findByRole('alert');
      expect(alert.textContent).toContain('Mot de passe incorrect');
      expect(field.getAttribute('aria-describedby')).toBe(alert.id);
    });
  });

  it('keeps asking for a code while the secret still opens', async () => {
    enabled = true;
    post.mockImplementation(() => Promise.resolve({ ok: true }));
    mount();
    await act(async () => {
      (await screen.findByRole('button', { name: i18n.t('settings:twoFactor.disable') })).click();
    });

    expect(screen.queryByText(i18n.t('settings:twoFactor.secretLost'))).toBeNull();
    expect(screen.queryByLabelText(i18n.t('settings:twoFactor.disablePasswordLabel'))).toBeNull();
    const field = screen.getByLabelText(i18n.t('settings:twoFactor.disableCodeLabel'));
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
      setter?.call(field, '123456');
      field.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () => {
      screen.getByRole('button', { name: i18n.t('settings:twoFactor.confirmDisable') }).click();
    });

    expect(post).toHaveBeenCalledWith('/auth/2fa/disable', { code: '123456' });
  });

  /**
   * A fresh set of recovery codes is a complete second-factor proof: it signs in, and it
   * stands in front of the account deletion and the erasure. So the server asks for the
   * current second factor before minting one, and the card has to ask the reader for it:
   * a button that posted an empty body minted that proof from the session alone.
   */
  describe('regenerating the recovery codes', () => {
    beforeEach(() => {
      enabled = true;
    });

    const openRegenerate = async () => {
      mount();
      const button = await screen.findByRole('button', {
        name: i18n.t('settings:twoFactor.regenerate'),
      });
      await act(async () => button.click());
    };

    const type = async (field: Element, value: string) => {
      await act(async () => {
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
        setter?.call(field, value);
        field.dispatchEvent(new Event('input', { bubbles: true }));
      });
    };

    it('mints nothing until a code is typed, and sends it', async () => {
      post.mockImplementation(() => Promise.resolve({ recoveryCodes: CODES }));
      await openRegenerate();

      const confirm = screen.getByRole('button', {
        name: i18n.t('settings:twoFactor.confirm'),
      }) as HTMLButtonElement;
      expect(confirm.disabled).toBe(false);
      await act(async () => confirm.click());
      expect(post).not.toHaveBeenCalled();

      await type(screen.getByLabelText(i18n.t('settings:secondFactor.codeLabel')), '123456');
      await act(async () => confirm.click());

      expect(post).toHaveBeenCalledWith('/auth/2fa/recovery-codes', { code: '123456' });
      expect(await screen.findByText(FIRST_CODE)).toBeTruthy();
    });

    /**
     * The reader whose phone is the thing that is gone: a recovery code is a second
     * factor too, and spending one to refill the set is what the documentation tells
     * them to do. The same way out the irreversible confirmations offer.
     */
    it('takes a recovery code from a reader who has no authenticator to hand', async () => {
      post.mockImplementation(() => Promise.resolve({ recoveryCodes: CODES }));
      await openRegenerate();

      await act(async () => {
        screen.getByRole('button', { name: i18n.t('settings:secondFactor.useRecovery') }).click();
      });
      await type(screen.getByLabelText(i18n.t('settings:secondFactor.recoveryLabel')), 'wxyz-8888');
      await act(async () => {
        screen.getByRole('button', { name: i18n.t('settings:twoFactor.confirm') }).click();
      });

      expect(post).toHaveBeenCalledWith('/auth/2fa/recovery-codes', {
        recoveryCode: 'wxyz-8888',
      });
    });

    it('says so when the server refuses the code, and mints nothing', async () => {
      post.mockImplementation(() => Promise.reject(new ApiError(401, 'Code invalide')));
      await openRegenerate();

      await type(screen.getByLabelText(i18n.t('settings:secondFactor.codeLabel')), '123456');
      await act(async () => {
        screen.getByRole('button', { name: i18n.t('settings:twoFactor.confirm') }).click();
      });

      const alert = await screen.findByRole('alert');
      expect(alert.textContent).toContain('Code invalide');
      // Nothing was minted, so the one-time box must not be on screen.
      expect(screen.queryByText(FIRST_CODE)).toBeNull();
    });
  });
});

/**
 * The device list, which cannot be empty for the reader reading it.
 *
 * Whoever is on this page is signed in, so `GET /auth/sessions` always answers with at
 * least their own session, and "Aucune autre session active" can only ever be a sentence
 * about a request that has not come back. The card refuses to print it over a failure and
 * over the wait alike: a reader who came to revoke a device they do not recognise would
 * otherwise be told there is none to revoke, for as long as the request takes.
 */
describe('the list of connected devices', () => {
  const TWO_FACTOR = { enabled: false, recoveryCodesLeft: 0, secretReadable: true };

  beforeEach(async () => {
    get.mockReset();
    post.mockReset();
    await act(() => i18n.changeLanguage('fr'));
  });

  afterEach(cleanup);

  it('says nothing about the other sessions before the answer arrives', async () => {
    get.mockImplementation((path: string) =>
      path === '/auth/sessions' ? new Promise(() => {}) : Promise.resolve(TWO_FACTOR),
    );
    mount();
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(screen.queryByText(i18n.t('settings:sessions.empty'))).toBeNull();
    expect(screen.getByText(i18n.t('settings:sessions.loading'))).toBeTruthy();
  });

  it('says so as soon as the answer is in and carries nothing else', async () => {
    get.mockImplementation((path: string) =>
      path === '/auth/sessions' ? Promise.resolve([]) : Promise.resolve(TWO_FACTOR),
    );
    mount();

    expect(await screen.findByText(i18n.t('settings:sessions.empty'))).toBeTruthy();
  });
});

/**
 * The demonstration account is one account behind one password, shared by everybody who
 * visits. Offering it an "Activer" button was a promise the product cannot keep: the
 * server refuses the write, so the visitor met a refusal after choosing to act.
 *
 * The card answered that by taking the button away and printing "Désactivé en mode
 * démonstration." in its place, which told the truth and showed nothing: the reader
 * this demonstration exists for is somebody weighing whether to run Badlen at home, and
 * a settings card with its control removed is an argument against it. The button is
 * back, under the veil `DemoLock` draws on every locked setting, and the three things
 * anchored here are the three that make the veil worth more than the sentence: the
 * feature is still legible, the control cannot be reached, and an ordinary account
 * inherits none of it.
 */
describe('two-factor authentication on the demonstration account', () => {
  beforeEach(async () => {
    enabled = false;
    secretReadable = true;
    isDemo = false;
    get.mockReset();
    post.mockReset();
    get.mockImplementation((path: string) =>
      path === '/auth/sessions'
        ? Promise.resolve([])
        : Promise.resolve({ enabled, recoveryCodesLeft: 0, secretReadable }),
    );
    await act(() => i18n.changeLanguage('fr'));
  });

  afterEach(cleanup);

  it('shows the control, locks it, and takes it out of the keyboard path', async () => {
    isDemo = true;
    const { container } = mount();

    // The card is still there, badge and all: a reader deciding whether to self-host
    // has to see that Badlen carries a second factor.
    expect(await screen.findByText(i18n.t('settings:twoFactor.title'))).toBeTruthy();
    expect(screen.getByText(i18n.t('settings:twoFactor.disabled'))).toBeTruthy();
    // And the button with it, which the removed sentence never showed.
    const enable = screen.getByRole('button', { name: i18n.t('settings:twoFactor.enable') });
    expect(enable).toBeTruthy();

    // The lock, which is what a blur alone would not be: the button sits inside the
    // inert subtree, so no Tab reaches it and no click starts anything.
    expect(enable.closest('[inert]')).not.toBeNull();
    expect(reachable(container).map((el) => el.textContent)).toEqual([]);
    // One marker per locked card: the second factor and the session list.
    expect(screen.getAllByText(i18n.t('demoLock.note'))).toHaveLength(2);
    expect(post).not.toHaveBeenCalled();
  });

  it('says so in both languages', async () => {
    isDemo = true;
    await act(() => i18n.changeLanguage('en'));
    mount();

    const en = i18n.t('demoLock.note');
    expect(await screen.findByText(i18n.t('settings:twoFactor.title'))).toBeTruthy();
    expect(screen.getAllByText(en).length).toBeGreaterThan(0);
    expect(en).toContain('demonstration');
    await act(() => i18n.changeLanguage('fr'));
    expect(i18n.t('demoLock.note')).toContain('démonstration');
  });

  it('changes nothing for an ordinary account', async () => {
    isDemo = false;
    const { container } = mount();

    const enable = await screen.findByRole('button', {
      name: i18n.t('settings:twoFactor.enable'),
    });
    expect(enable.closest('[inert]')).toBeNull();
    expect(reachable(container)).toContain(enable);
    expect(screen.queryByText(i18n.t('demoLock.note'))).toBeNull();
    expect(container.querySelector('[inert]')).toBeNull();
  });
});

/**
 * The other half of the tab, and its two gestures: signing the other devices out, and the
 * bin on each row. The list they act on is veiled with them, because a bin under a veil
 * beside a live row reads as a drawing rather than a refusal.
 */
describe('the sessions on the demonstration account', () => {
  const SESSIONS = [
    {
      id: 'a',
      userAgent: 'Mozilla/5.0 (Macintosh) Chrome/1',
      ip: '10.0.0.1',
      createdAt: '2026-01-01T00:00:00.000Z',
      lastUsedAt: '2026-01-20T00:00:00.000Z',
      expiresAt: '2026-02-01T00:00:00.000Z',
      current: true,
    },
    {
      id: 'b',
      userAgent: 'Mozilla/5.0 (X11; Linux) Firefox/1',
      ip: '10.0.0.2',
      createdAt: '2026-01-02T00:00:00.000Z',
      lastUsedAt: '2026-01-02T00:00:00.000Z',
      expiresAt: '2026-02-02T00:00:00.000Z',
      current: false,
    },
  ];

  beforeEach(async () => {
    enabled = false;
    secretReadable = true;
    isDemo = false;
    get.mockReset();
    post.mockReset();
    get.mockImplementation((path: string) =>
      path === '/auth/sessions'
        ? Promise.resolve(SESSIONS)
        : Promise.resolve({ enabled, recoveryCodesLeft: 0, secretReadable }),
    );
    await act(() => i18n.changeLanguage('fr'));
  });

  afterEach(cleanup);

  it('leaves the devices visible and lets neither the bin nor the revocation be pressed', async () => {
    isDemo = true;
    const { container } = mount();

    // The devices are still legible, which is the point of a veil rather than a
    // removal, and so are the two controls.
    expect(await screen.findByText(/Firefox/)).toBeTruthy();
    const bin = screen.getByRole('button', { name: i18n.t('settings:sessions.revoke') });
    const others = screen.getByRole('button', {
      name: i18n.t('settings:sessions.revokeOthers', { count: 1 }),
    });
    expect(bin.closest('[inert]')).not.toBeNull();
    expect(others.closest('[inert]')).not.toBeNull();
    // Nothing anywhere on the tab answers a Tab.
    expect(reachable(container)).toEqual([]);
  });

  it('leaves both controls alive on an ordinary account', async () => {
    isDemo = false;
    const { container } = mount();

    expect(await screen.findByText(/Firefox/)).toBeTruthy();
    expect(container.querySelector('[inert]')).toBeNull();
    expect(reachable(container)).toContain(
      screen.getByRole('button', { name: i18n.t('settings:sessions.revoke') }),
    );
    expect(reachable(container)).toContain(
      screen.getByRole('button', {
        name: i18n.t('settings:sessions.revokeOthers', { count: 1 }),
      }),
    );
  });
});

/**
 * What the line under a device says.
 *
 * The screen is where a reader goes to find a sign-in that is not theirs, and until the
 * renewal stopped re-dating the session every row read as opened minutes ago. So the row
 * has to carry the two dates apart: the day the session was opened, and the day it was
 * last used.
 */
describe('the dates on a session', () => {
  const RENEWED = {
    id: 'a',
    userAgent: 'Mozilla/5.0 (X11; Linux) Firefox/1',
    ip: '10.0.0.1',
    createdAt: '2026-01-01T00:00:00.000Z',
    lastUsedAt: '2026-01-20T00:00:00.000Z',
    expiresAt: '2026-02-01T00:00:00.000Z',
    current: true,
  };

  beforeEach(async () => {
    enabled = false;
    secretReadable = true;
    isDemo = false;
    get.mockReset();
    post.mockReset();
    get.mockImplementation((path: string) =>
      path === '/auth/sessions'
        ? Promise.resolve([RENEWED])
        : Promise.resolve({ enabled, recoveryCodesLeft: 0, secretReadable }),
    );
    await act(() => i18n.changeLanguage('fr'));
  });

  afterEach(cleanup);

  it('names the day it was opened and the day it was last used', async () => {
    mount();
    await screen.findByText(/Firefox/);
    const line = screen.getByText(
      asRead(
        i18n.t('settings:sessions.since', {
          created: formatDate(RENEWED.createdAt),
          seen: formatDate(RENEWED.lastUsedAt),
          expires: formatDate(RENEWED.expiresAt),
        }),
      ),
      { exact: false },
    );
    // The three dates are three different days, so a line that read the opening date
    // for all of them would not match.
    expect(line.textContent).toContain(formatDate(RENEWED.createdAt));
    expect(line.textContent).toContain(formatDate(RENEWED.lastUsedAt));
    expect(line.textContent).toContain(formatDate(RENEWED.expiresAt));
  });
});
