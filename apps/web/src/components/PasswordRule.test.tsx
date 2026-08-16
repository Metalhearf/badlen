import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { PASSWORD_MIN_LENGTH, PASSWORD_MAX_LENGTH } from '@badlen/shared';
import i18n from '../i18n';
// The real one, carrying a `status`: the reset screen now tells a dead link from a
// refused password by that number, so a stand-in `extends Error` would prove nothing.
import { ApiError } from '../lib/api';
import { installLocalStorage } from '../test/localStorage';

installLocalStorage();

const get = vi.fn();
const post = vi.fn();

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
  api: {
    get: (path: string) => get(path),
    post: (path: string, body: unknown) => post(path, body),
    patch: vi.fn(),
    del: vi.fn(),
  },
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
    post.mockReset();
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
   * What the sentence stopped saying on 2026-08-17.
   *
   * It used to carry two more clauses: a method — "Quatre mots sans rapport entre eux font
   * l'affaire" — and the list of four things that would get a password refused. The
   * maintainer cut both, the first because advice in the middle of a form is noise and the
   * second because three of those four stopped being refusals the same day. What is left
   * is the two bounds and the absence of a composition rule, which is all the server will
   * actually turn a password down for on length grounds.
   */
  it('states the bounds and recommends no method', async () => {
    for (const lang of ['fr', 'en'] as const) {
      await act(() => i18n.changeLanguage(lang));
      cleanup();
      inQueries(<ResetPassword />);
      const said = (await screen.findByText(rule())).textContent ?? '';
      expect(`${lang}: ${said}`).not.toMatch(/quatre mots|four words|refus|Four unrelated/i);
      expect(`${lang}: ${said}`).not.toMatch(/badlen|identifiant|username/i);
    }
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
    const button = (await screen.findByText(i18n.t('settings:password.submit'))).closest('button')!;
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

  /**
   * The other half of the maintainer's 2026-08-17 decision. Until that day a password
   * holding the reader's username was refused by the server; now it is accepted, and the
   * only thing that happens is this sentence. So the assertion is in two parts and the
   * second is the one that matters: the note is there, and it changes nothing.
   */
  it('remarks on the reader’s own username without standing in the way', async () => {
    await openSignUp();
    typeInto(screen.getByLabelText(i18n.t('auth:field.email')), 'ada@exemple.fr');
    typeInto(screen.getByLabelText(i18n.t('auth:field.username')), 'ada');
    typeInto(screen.getByLabelText(i18n.t('auth:field.password')), 'ada-quai-1867');

    expect(screen.getByText(i18n.t('common:password.echo', { fragment: 'ada' }))).toBeTruthy();
    const submit = screen.getByText(i18n.t('auth:button.createAccount')).closest('button')!;
    expect(submit.disabled).toBe(false);
    // And the note is a remark and not an error: an `alert` would be read out as one and
    // would put the field in the same visual state as a refusal.
    expect(screen.queryByRole('alert')).toBeNull();
  });

  /** Nothing to remark on is nothing said: the note is absent, not empty. */
  it('says nothing about a password that holds none of the reader', async () => {
    await openSignUp();
    typeInto(screen.getByLabelText(i18n.t('auth:field.username')), 'ada');
    typeInto(screen.getByLabelText(i18n.t('auth:field.password')), 'xK7#mQ2$vL9!');
    expect(screen.queryByText(/se devine|gets tried first/)).toBeNull();
  });

  /**
   * The change card knows who is signed in without being told, so the note reads the
   * account rather than a field on the page. It still does not gate the button: the length
   * is met, so `canSubmit` is true and stays true.
   */
  it('reads the signed-in account on the change card, and still lets it through', async () => {
    currentUser = ADA;
    inQueries(<PasswordCard />);
    const button = (await screen.findByText(i18n.t('settings:password.submit'))).closest('button')!;
    typeInto(screen.getByLabelText(i18n.t('settings:password.current')), 'ancien');
    for (const id of ['settings:password.new', 'settings:password.confirm']) {
      typeInto(screen.getByLabelText(i18n.t(id)), 'ada-quai-1867');
    }
    expect(screen.getByText(i18n.t('common:password.echo', { fragment: 'ada' }))).toBeTruthy();
    expect(button.disabled).toBe(false);
  });

  /**
   * The reset form holds a token and no identity, so it can only recognise the half a
   * stranger would guess from the page. Asserted because it is the screen where the note
   * is weakest, and somebody reading the component would otherwise expect it to say more.
   */
  it('recognises the product’s name on the reset form, which knows nobody', async () => {
    inQueries(<ResetPassword />);
    const field = await screen.findByLabelText(i18n.t('auth:reset.password'));
    typeInto(field, 'quai-badlen-186');
    expect(screen.getByText(i18n.t('common:password.echo', { fragment: 'badlen' }))).toBeTruthy();
    typeInto(field, 'ada-quai-186789');
    expect(screen.queryByText(/se devine|gets tried first/)).toBeNull();
  });

  /**
   * The reset form's refusal, which was about the wrong thing entirely.
   *
   * It turned every `ApiError` into "Ce lien est invalide ou a expiré. Demandez-en un
   * nouveau." — so a password refused for its length or its weakness told a reader their
   * link was dead and sent them to request another one, which would have refused the same
   * password. The server now answers 410 for a dead link and 400 for a refused password,
   * and this screen shows the sentence that belongs to each.
   */
  it('says what is wrong with the password rather than blaming the link', async () => {
    inQueries(<ResetPassword />);
    const field = await screen.findByLabelText(i18n.t('auth:reset.password'));
    typeInto(field, 'motdepasse12');
    typeInto(screen.getByLabelText(i18n.t('auth:reset.confirm')), 'motdepasse12');
    post.mockRejectedValue(new ApiError(400, '« motdepasse » est un mot courant.'));

    await act(async () => {
      screen.getByText(i18n.t('auth:reset.submit')).closest('button')!.click();
    });
    expect((await screen.findByRole('alert')).textContent).toBe(
      '« motdepasse » est un mot courant.',
    );
    expect(screen.queryByText(i18n.t('auth:reset.invalid'))).toBeNull();
  });

  /** And the link sentence still belongs to the link, which is the only 410 here. */
  it('keeps the "ask for a new link" sentence for a link that is actually dead', async () => {
    inQueries(<ResetPassword />);
    const field = await screen.findByLabelText(i18n.t('auth:reset.password'));
    typeInto(field, 'quai-1867-brou');
    typeInto(screen.getByLabelText(i18n.t('auth:reset.confirm')), 'quai-1867-brou');
    post.mockRejectedValue(new ApiError(410, 'Lien invalide ou expiré'));

    await act(async () => {
      screen.getByText(i18n.t('auth:reset.submit')).closest('button')!.click();
    });
    expect((await screen.findByRole('alert')).textContent).toBe(i18n.t('auth:reset.invalid'));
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
