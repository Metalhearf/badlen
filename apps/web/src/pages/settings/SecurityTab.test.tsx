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
    get.mockReset();
    post.mockReset();
    get.mockImplementation((path: string) =>
      path === '/auth/sessions'
        ? Promise.resolve([])
        : Promise.resolve({ enabled, recoveryCodesLeft: enabled ? 2 : 0 }),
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
});
