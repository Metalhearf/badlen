import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import i18n from '../../i18n';
import { installLocalStorage } from '../../test/localStorage';

installLocalStorage();

class FakeApiError extends Error {
  constructor(
    public status: number,
    message: string,
    public body: Record<string, unknown> = {},
  ) {
    super(message);
  }
}

const get = vi.fn();
const post = vi.fn();

vi.mock('../../lib/api', () => ({
  api: {
    get: (path: string) => get(path),
    post: (path: string, body?: unknown) => post(path, body),
    del: vi.fn(),
  },
  ApiError: FakeApiError,
}));

// Which account is reading. Mutable, because the whole point of the demonstration test
// below is that one component answers two ways.
let isDemo = false;
vi.mock('../../auth/AuthProvider', () => ({
  useAuth: () => ({ user: { username: 'ada', isDemo } }),
}));

vi.mock('../../lib/clipboard', () => ({ copyText: vi.fn(async () => true) }));
vi.mock('../../lib/download', () => ({ downloadBlob: vi.fn() }));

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
  await act(async () => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
    setter?.call(input, '123456');
    input.dispatchEvent(new Event('input', { bubbles: true }));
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
      return Promise.reject(new FakeApiError(400, 'Code invalide'));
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
      expect(await screen.findByText(i18n.t('settings:twoFactor.secretLost'))).toBeTruthy();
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
      // Nothing typed, nothing to send.
      expect(confirm.disabled).toBe(true);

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
      post.mockImplementation(() =>
        Promise.reject(new FakeApiError(401, 'Mot de passe incorrect')),
      );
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
describe('la liste des appareils connectés', () => {
  const TWO_FACTOR = { enabled: false, recoveryCodesLeft: 0, secretReadable: true };

  beforeEach(async () => {
    get.mockReset();
    post.mockReset();
    await act(() => i18n.changeLanguage('fr'));
  });

  afterEach(cleanup);

  it('ne parle pas des autres sessions avant que la reponse arrive', async () => {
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

  it('le dit des que la reponse est la et qu elle ne porte rien d autre', async () => {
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
 * server refuses the write, so the visitor met a refusal after choosing to act, and had
 * they somehow succeeded they would have locked out every visitor after them.
 *
 * Both halves are anchored here on purpose. The lock is worthless if the sentence hides
 * the feature from somebody weighing whether to install Badlen at home, and it is a
 * regression if an ordinary account inherits it.
 */
describe('la double authentification sur le compte de démonstration', () => {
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

  it('remplace la commande par la raison, sans masquer la fonctionnalité', async () => {
    isDemo = true;
    mount();

    // The card is still there, badge and all: a reader deciding whether to self-host
    // has to see that Badlen carries a second factor.
    expect(await screen.findByText(i18n.t('settings:twoFactor.title'))).toBeTruthy();
    expect(screen.getByText(i18n.t('settings:twoFactor.disabled'))).toBeTruthy();
    // And in the place of the button, the reason, which names the sharing rather than
    // saying "indisponible" and leaving the reader to guess.
    expect(screen.getByText(i18n.t('settings:twoFactor.demoBlocked'))).toBeTruthy();
    expect(screen.queryByRole('button', { name: i18n.t('settings:twoFactor.enable') })).toBeNull();

    // Nothing was even offered, so nothing could be started.
    expect(post).not.toHaveBeenCalled();
  });

  it('le dit dans les deux langues', async () => {
    isDemo = true;
    await act(() => i18n.changeLanguage('en'));
    mount();

    const en = i18n.t('settings:twoFactor.demoBlocked');
    expect(await screen.findByText(en)).toBeTruthy();
    expect(en).toContain('shared');
    await act(() => i18n.changeLanguage('fr'));
    expect(i18n.t('settings:twoFactor.demoBlocked')).toContain('partagé');
  });

  it('ne change rien pour un compte ordinaire', async () => {
    isDemo = false;
    mount();

    expect(
      await screen.findByRole('button', { name: i18n.t('settings:twoFactor.enable') }),
    ).toBeTruthy();
    expect(screen.queryByText(i18n.t('settings:twoFactor.demoBlocked'))).toBeNull();
  });
});
