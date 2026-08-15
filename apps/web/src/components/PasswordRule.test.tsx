import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { PASSWORD_MIN_LENGTH, PASSWORD_MAX_LENGTH } from '@badlen/shared';
import i18n from '../i18n';
import { installLocalStorage } from '../test/localStorage';

installLocalStorage();

const get = vi.fn();

/**
 * Who is signed in, per test. The sign-in screen redirects away the moment there is a
 * user and the settings card only exists behind one, so a single fixed answer here
 * would render one of the two as an empty body.
 */
const ADA = { username: 'ada', email: 'ada@exemple.fr', isDemo: false };
let currentUser: typeof ADA | null = null;

vi.mock('../auth/AuthProvider', () => ({
  useAuth: () => ({
    get user() {
      return currentUser;
    },
    login: vi.fn(),
    register: vi.fn(),
    demoLogin: vi.fn(),
    refresh: vi.fn(),
  }),
}));

vi.mock('../lib/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/api')>()),
  api: { get: (path: string) => get(path), post: vi.fn(), patch: vi.fn(), del: vi.fn() },
}));

vi.mock('../../lib/api', async () => ({
  api: { get: vi.fn(), post: vi.fn(), patch: vi.fn(), del: vi.fn() },
  ApiError: class ApiError extends Error {},
}));

const { Login } = await import('../pages/Login');
const { ResetPassword } = await import('../pages/PasswordReset');
const { PasswordCard } = await import('../pages/settings/AccountTab');

/** Write into an input the way the browser does, so React's onChange runs. */
function typeInto(input: HTMLElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
  setter?.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

const inQueries = (node: React.ReactNode) =>
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { mutations: { retry: false } } })}
    >
      <MemoryRouter initialEntries={['/reinitialiser?token=t']}>{node}</MemoryRouter>
    </QueryClientProvider>,
  );

/** Sign-up is behind the switch, so the rule is only reachable after it is pressed. */
async function openSignUp() {
  inQueries(<Login />);
  const toRegister = await screen.findByText(i18n.t('auth:switch.toRegisterAction'));
  await act(async () => {
    toRegister.closest('button')!.click();
  });
}

const rule = () =>
  i18n.t('common:password.rule', {
    min: PASSWORD_MIN_LENGTH,
    max: PASSWORD_MAX_LENGTH,
  });

/**
 * The rule, said before anything is typed, on all three screens where a password is
 * chosen and on none of the screens where one is only proved.
 *
 * All three used to say nothing. Sign-up and the reset form drew a box labelled "Mot de
 * passe" and left the reader to discover the length by being refused; the settings card
 * put "(10 car. min)" in its own label, which was the only sentence anywhere and was
 * quoting a figure it had typed itself. That last one is the shape these tests are
 * really about: the numbers here come from `@badlen/shared`, so a policy change that
 * forgets a screen fails rather than leaving a stale promise on it.
 */
describe('the password rule', () => {
  beforeEach(async () => {
    get.mockReset();
    get.mockResolvedValue({ registrationEnabled: true, demoAvailable: false });
    currentUser = null;
    await act(() => i18n.changeLanguage('fr'));
  });
  afterEach(cleanup);

  it('is on the sign-up screen before a character is typed', async () => {
    await openSignUp();
    expect(screen.getByText(rule())).toBeTruthy();
  });

  it('is on the reset screen before a character is typed', async () => {
    inQueries(<ResetPassword />);
    expect(await screen.findByText(rule())).toBeTruthy();
  });

  it('is on the change card before a character is typed', async () => {
    currentUser = ADA;
    inQueries(<PasswordCard />);
    expect(await screen.findByText(rule())).toBeTruthy();
  });

  /**
   * Sign-in reads a password that already exists, so it carries no minimum and must not
   * claim one: the accounts made under the older ten-character rule, and the
   * four-character demo account, sign in as they always did.
   */
  it('is absent from the sign-in screen, which imposes no minimum', async () => {
    inQueries(<Login />);
    await screen.findByLabelText(i18n.t('auth:field.password'));
    expect(screen.queryByText(rule())).toBeNull();
    expect(
      (screen.getByLabelText(i18n.t('auth:field.password')) as HTMLInputElement).minLength,
    ).toBe(-1);
  });

  it('quotes the bounds the server enforces, in both languages', async () => {
    for (const lang of ['fr', 'en'] as const) {
      await act(() => i18n.changeLanguage(lang));
      cleanup();
      inQueries(<ResetPassword />);
      const said = await screen.findByText(rule());
      expect(`${lang}: ${said.textContent}`).toContain(String(PASSWORD_MIN_LENGTH));
      expect(`${lang}: ${said.textContent}`).toContain(String(PASSWORD_MAX_LENGTH));
    }
  });

  it('is what the field points a screen reader at', async () => {
    inQueries(<ResetPassword />);
    const field = await screen.findByLabelText(i18n.t('auth:reset.password'));
    const describedBy = field.getAttribute('aria-describedby');
    expect(describedBy).toBeTruthy();
    expect(document.getElementById(describedBy!)?.textContent).toBe(rule());
  });

  /**
   * No `maxLength` attribute anywhere, deliberately. The browser enforces that one by
   * throwing away everything past the limit as the text is inserted, without a word, and
   * a reader pasting a generated passphrase would sign up with a password they never
   * chose and cannot reproduce. OWASP: "Do not silently truncate passwords." The ceiling
   * is stated in the rule above and refused by the server with a sentence.
   */
  it('leaves the ceiling to the server rather than truncating a paste', async () => {
    await openSignUp();
    const field = screen.getByLabelText(i18n.t('auth:field.password')) as HTMLInputElement;
    expect(field.maxLength).toBe(-1);
    expect(field.minLength).toBe(PASSWORD_MIN_LENGTH);
  });

  /**
   * The change card gates its own button, and it used to gate it on `.length`, which
   * counts UTF-16 units. Sixteen emoji measure thirty-two there and would have lit the
   * button up on a password eight short of the minimum, for a refusal that arrives from
   * the server and lands in a different part of the card.
   */
  it('gates the change button on code points, the way the server counts', async () => {
    currentUser = ADA;
    inQueries(<PasswordCard />);
    const button = (await screen.findByText(i18n.t('settings:password.submit'))).closest(
      'button',
    )!;
    typeInto(screen.getByLabelText(i18n.t('settings:password.current')), 'ancien');

    const halfway = '🔒'.repeat(Math.ceil(PASSWORD_MIN_LENGTH / 2));
    expect(halfway.length).toBeGreaterThanOrEqual(PASSWORD_MIN_LENGTH);
    for (const id of ['settings:password.new', 'settings:password.confirm']) {
      typeInto(screen.getByLabelText(i18n.t(id)), halfway);
    }
    expect(button.disabled).toBe(true);

    const enough = '🔒'.repeat(PASSWORD_MIN_LENGTH);
    for (const id of ['settings:password.new', 'settings:password.confirm']) {
      typeInto(screen.getByLabelText(i18n.t(id)), enough);
    }
    expect(button.disabled).toBe(false);
  });

  /** The label carries the field's name and nothing else: the figure lives in one place. */
  it('leaves no second copy of the figure in a label', async () => {
    for (const lang of ['fr', 'en'] as const) {
      await act(() => i18n.changeLanguage(lang));
      for (const key of ['settings:password.new', 'settings:password.confirm']) {
        expect(`${lang} ${key}: ${i18n.t(key)}`).not.toMatch(/\d/);
      }
    }
  });
});
