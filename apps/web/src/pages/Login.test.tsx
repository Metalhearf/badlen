import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router';
import i18n from '../i18n';
import { installLocalStorage } from '../test/localStorage';

installLocalStorage();

const login = vi.fn();

const { stubSession } = await import('../test/doubles/auth');
stubSession(() => ({ login, register: vi.fn() }));
const { get } = await import('../test/doubles/api');

// Imported after the mocks so the component picks them up.
const { Login } = await import('./Login');

/**
 * The screen, with a query client of its own.
 *
 * `retry: false`, where the app retries three times: this suite makes `/auth/config` fail
 * on purpose, and the real rule would keep the failure from ever reaching the screen
 * inside a test.
 */
function mount() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <Login />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

/** Write into an input the way the browser does, so React's onChange runs. */
function typeInto(input: HTMLElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
  setter?.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

/**
 * A paste, performed the way the browser performs it.
 *
 * `maxlength` is an editing constraint: the browser truncates the text it is about
 * to insert before any listener runs, so React only ever sees the shortened value.
 * jsdom does not model that step (assigning `.value` bypasses every editing
 * constraint), so it is applied here, reading the limit off the field itself.
 *
 * That is what makes this a regression pin rather than a tautology: with no
 * `maxlength` on the field, nothing is truncated and the normaliser owns the
 * length; put one back and this helper starts throwing a character away again,
 * exactly as Firefox and Chrome would.
 */
function pasteInto(input: HTMLInputElement, text: string) {
  const limit = input.maxLength;
  typeInto(input, limit >= 0 ? text.slice(0, limit) : text);
}

/** Sign in far enough to be asked for the two-factor code. */
async function reachCodeStep(): Promise<HTMLInputElement> {
  login.mockResolvedValue({ totpRequired: true });
  mount();
  typeInto(await screen.findByLabelText(i18n.t('auth:field.identifier')), 'ada');
  typeInto(screen.getByLabelText(i18n.t('auth:field.password')), 'un-mot-de-passe');
  await act(async () => {
    document.querySelector('form')!.requestSubmit();
  });
  return (await screen.findByLabelText(i18n.t('auth:field.code'))) as HTMLInputElement;
}

describe('the two-factor code field on the sign-in page', () => {
  beforeEach(async () => {
    login.mockReset();
    get.mockReset();
    get.mockResolvedValue({ registrationEnabled: true });
    await act(() => i18n.changeLanguage('fr'));
  });

  afterEach(cleanup);

  // B11: a code that has just served is not called wrong.
  it('says a spent code has just been used, and a wrong one is invalid', async () => {
    const input = await reachCodeStep();
    pasteInto(input, '123456');
    login.mockResolvedValue({ totpRequired: true, codeSpent: true });
    await act(async () => document.querySelector('form')!.requestSubmit());
    expect(screen.getByRole('alert').textContent).toBe(i18n.t('auth:error.codeSpent'));
    login.mockResolvedValue({ totpRequired: true });
    await act(async () => document.querySelector('form')!.requestSubmit());
    expect(screen.getByRole('alert').textContent).toBe(i18n.t('auth:error.invalidCode'));
  });

  it('keeps all six digits when the code is pasted in two groups of three', async () => {
    // Authenticator apps show the code as "123 456", so pasting it with the space
    // is the ordinary gesture, not an edge case.
    const input = await reachCodeStep();
    pasteInto(input, '123 456');
    expect(input.value).toBe('123456');
  });

  it('is not remembered by the browser, and still offers the code from a phone', async () => {
    // Firefox's form history is keyed on `name`, and a one-time code is spent the
    // moment it is used: remembering it can only produce a dropdown of dead values.
    const input = await reachCodeStep();
    expect(input.hasAttribute('name')).toBe(false);
    expect(input.getAttribute('autocomplete')).toBe('one-time-code');

    await act(async () => {
      screen.getByText(i18n.t('auth:link.useRecovery')).click();
    });
    const recovery = await screen.findByLabelText(i18n.t('auth:field.recoveryCode'));
    expect(recovery.hasAttribute('name')).toBe(false);
    expect(recovery.getAttribute('autocomplete')).toBe('one-time-code');
  });

  it('wears the shared code dressing rather than a look of its own', async () => {
    // One input, fixed pitch and wide tracking (.field-code), the same class the
    // two settings fields carry: the same code should not look like two things.
    const input = await reachCodeStep();
    expect(input.className).toContain('field-code');
    expect(input.tagName).toBe('INPUT');
  });

  it('lets the normaliser own the length rather than the browser', async () => {
    const input = await reachCodeStep();
    // No `maxlength`: it would apply to the raw text, ahead of the strip.
    expect(input.hasAttribute('maxlength')).toBe(false);
    // The normaliser still refuses a seventh digit and every non-digit.
    pasteInto(input, '12a34b56c78');
    expect(input.value).toBe('123456');
  });

  it('keeps the way back shut while a code is being checked', async () => {
    const input = await reachCodeStep();
    pasteInto(input, '123456');
    login.mockReturnValue(new Promise(() => {}));
    await act(async () => document.querySelector('form')!.requestSubmit());
    const back = screen.getByText(i18n.t('auth:link.backToLogin')).closest('button')!;
    expect(back.disabled).toBe(true);
  });
});

describe('a refused sign-in', () => {
  beforeEach(async () => {
    login.mockReset();
    get.mockReset();
    get.mockResolvedValue({ registrationEnabled: true });
    await act(() => i18n.changeLanguage('fr'));
  });

  afterEach(cleanup);

  /**
   * The most common failure in the whole product, and the one a reader is most
   * likely to meet without seeing the screen: the sentence has to interrupt, not
   * wait to be found somewhere under the password field.
   */
  it('is announced and not merely displayed', async () => {
    login.mockRejectedValue(new Error('Identifiants invalides'));
    mount();
    typeInto(await screen.findByLabelText(i18n.t('auth:field.identifier')), 'ada');
    typeInto(screen.getByLabelText(i18n.t('auth:field.password')), 'mauvais');
    await act(async () => {
      document.querySelector('form')!.requestSubmit();
    });

    // The shared connection sentence, because the rejection is not an ApiError: what
    // matters here is the role the sentence is given, whichever sentence it is.
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toBe(i18n.t('common:actionError'));
  });

  // The pressed button went `disabled` while the request ran, and the focus fell to the body.
  it('leaves the focus on the refusal, not on the body', async () => {
    login.mockRejectedValue(new Error('Identifiants invalides'));
    mount();
    typeInto(await screen.findByLabelText(i18n.t('auth:field.identifier')), 'ada');
    typeInto(screen.getByLabelText(i18n.t('auth:field.password')), 'mauvais');
    const button = screen.getByRole('button', { name: i18n.t('auth:button.login') });
    button.focus();
    await act(async () => button.click());

    const alert = await screen.findByRole('alert');
    expect(document.activeElement).toBe(alert);
  });
});

describe('the configuration query failing', () => {
  beforeEach(async () => {
    login.mockReset();
    get.mockReset();
    await act(() => i18n.changeLanguage('fr'));
  });

  afterEach(cleanup);

  /**
   * `GET /auth/config` is what tells this screen whether sign-up is open. Swallowing its
   * failure in a bare `.catch()` takes the register link away with nothing said.
   */
  it('says so, instead of quietly dropping the register link', async () => {
    get.mockRejectedValue(new Error('net::ERR_NETWORK_CHANGED'));
    mount();

    const notice = await screen.findByRole('status');
    expect(notice.textContent).toContain(i18n.t('auth:configFailed.title'));
    expect(notice.textContent).toContain(i18n.t('auth:configFailed.message'));

    // The way in it cannot vouch for is gone, as before; what is new is the sentence
    // above saying it. Signing in stays offered: credentials that are valid are still
    // worth a try, and this screen has no way of knowing they are not.
    expect(screen.queryByText(i18n.t('auth:switch.toRegisterAction'))).toBeNull();
    expect(screen.getByLabelText(i18n.t('auth:field.identifier'))).toBeTruthy();
  });

  it('keeps the notice and the focus on its retry while it asks again', async () => {
    get.mockRejectedValueOnce(new Error('down'));
    get.mockReturnValue(new Promise(() => {}));
    mount();
    const retry = await screen.findByText(i18n.t('auth:configFailed.retry'));
    retry.focus();
    await act(async () => retry.click());
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(screen.getByRole('status').contains(retry)).toBe(true);
    expect(document.activeElement).toBe(retry);
  });

  it('offers a retry that asks again, and takes the notice back down', async () => {
    get.mockRejectedValueOnce(new Error('net::ERR_NETWORK_CHANGED'));
    get.mockResolvedValue({ registrationEnabled: true });
    mount();

    const retry = await screen.findByText(i18n.t('auth:configFailed.retry'));
    await act(async () => {
      retry.click();
    });

    // The answer settles a macrotask after the click, the read going through the query
    // layer: awaiting the click alone leaves the refetch still in flight.
    await waitFor(() => expect(screen.queryByRole('status')).toBeNull());
    expect(get).toHaveBeenCalledTimes(2);
    // And the answer that finally landed is acted on: sign-up is offered again.
    expect(screen.getByText(i18n.t('auth:switch.toRegisterAction'))).toBeTruthy();
  });
});

// The brand panel, which carried the only h1, is not drawn on a phone.
it('heads the screen with the form, on every width', async () => {
  get.mockResolvedValue({ registrationEnabled: true });
  mount();
  const headings = await screen.findAllByRole('heading', { level: 1 });
  expect(headings.map((h) => h.textContent)).toEqual([i18n.t('auth:title.login')]);
});
