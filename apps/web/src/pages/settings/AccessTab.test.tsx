import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import i18n from '../../i18n';
import { installLocalStorage } from '../../test/localStorage';
import { reachable } from '../../test/inert';

installLocalStorage();

const { get, post, put, del } = await import('../../test/doubles/api');

// Which account is reading. Mutable, because the demonstration suite below asks the
// same components to answer the other way.
let isDemo = false;
const { stubSession } = await import('../../test/doubles/auth');
stubSession(() => ({ user: { username: 'ada', isDemo } }));
// Imported after the mocks so the component picks them up.
const { AccessTab } = await import('./AccessTab');

const READER = {
  id: 'k1',
  name: 'Notebook',
  prefix: 'bdl_aaa',
  scopes: ['accounts:read', 'transactions:read'],
  expiresAt: null,
  lastUsedAt: null,
  createdAt: '2026-01-01T00:00:00.000Z',
};
const WRITER = {
  ...READER,
  id: 'k2',
  name: 'Import MCP',
  prefix: 'bdl_bbb',
  scopes: ['accounts:read', 'transactions:write'],
};

const SECRET = 'bdl_ccc_this_is_the_only_time_it_is_readable';

let keys: (typeof READER)[] = [];

/**
 * react-query hands a resolved query to the component through
 * `setTimeout(cb, 0)`, so a render is a macrotask behind the promise and `act`
 * alone leaves the card showing what it showed before the answer. Three ticks and
 * not a poll: this tab holds two queries and a mutation that invalidates one of
 * them, which is three notifications deep at its worst, and a fixed count of ticks
 * costs the same on an idle machine as on a loaded one. A `waitFor` budget is a
 * wall clock, and a wall clock is what makes a gate fail for reasons that have
 * nothing to do with the behaviour it names.
 */
const settle = () =>
  act(async () => {
    for (let i = 0; i < 3; i++) await new Promise((r) => setTimeout(r, 0));
  });

/**
 * Everything below reaches for the DOM by selector and by text, and never by
 * accessible role.
 *
 * Computing an accessible name is the expensive part of a `*ByRole` query, and
 * this file drives a whole form: naming its dozen buttons and nine checkboxes
 * one query at a time ran the creation test past vitest's 5 s budget inside the
 * full suite while passing on its own, which is the shape of a gate that stops
 * being believed. The one accessible name this file does care about, the revoke
 * button's, is read off the attribute rather than searched for.
 */
let root: HTMLElement;

const buttonSaying = (label: string) => {
  const found = [...root.querySelectorAll('button')].find((b) => b.textContent?.trim() === label);
  if (!found) throw new Error(`no button saying ${label}`);
  return found;
};
const scopeBox = (scope: string) =>
  root.querySelector<HTMLInputElement>(`input[type=checkbox][value="${scope}"]`)!;
const says = (text: string) => root.textContent?.includes(text) ?? false;

function mount() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const { container } = render(
    <QueryClientProvider client={qc}>
      <AccessTab />
    </QueryClientProvider>,
  );
  root = container;
}

const click = (el: Element) => act(async () => (el as HTMLElement).click());

const type = (el: Element, value: string) =>
  act(async () => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
    setter?.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });

const label = (key: string) => i18n.t(`settings:${key}`);

describe('the access tab', () => {
  beforeEach(async () => {
    keys = [];
    get.mockReset();
    post.mockReset();
    del.mockReset();
    get.mockImplementation((path: string) =>
      path === '/api-keys' ? Promise.resolve(keys) : Promise.resolve([]),
    );
    await act(() => i18n.changeLanguage('fr'));
  });

  afterEach(cleanup);

  it('says of every key whether it can write, without reading its scopes one by one', async () => {
    keys = [READER, WRITER];
    mount();
    await settle();

    // One summary per key, and they disagree: that is the whole point of the line.
    const reaches = [...root.querySelectorAll('span')]
      .map((s) => s.textContent?.trim())
      .filter(
        (text) => text === label('apiKeys.reachRead') || text === label('apiKeys.reachWrite'),
      );
    expect(reaches).toEqual([label('apiKeys.reachRead'), label('apiKeys.reachWrite')]);
  });

  it('shows a freshly created secret once, and never again after it is dismissed', async () => {
    mount();
    await settle();

    await click(buttonSaying(label('apiKeys.new')));
    await type(root.querySelector('#apikey-name')!, 'Import');
    // The write scopes are offered on this form, so a key that writes is one the
    // reader can actually make here.
    await click(scopeBox('accounts:read'));
    await click(scopeBox('transactions:write'));

    post.mockImplementation(() => {
      const made = { ...WRITER, id: 'k3', name: 'Import', key: SECRET };
      keys = [made];
      return Promise.resolve(made);
    });
    await click(buttonSaying(label('apiKeys.create')));
    await settle();

    expect(says(SECRET)).toBe(true);
    expect(says(label('apiKeys.copyNow'))).toBe(true);

    await click(buttonSaying(label('apiKeys.copiedDone')));
    await settle();
    expect(says(SECRET)).toBe(false);

    // The key itself survived the dismissal; only the secret went.
    expect(says('Import')).toBe(true);
  });

  // A name and no box ticked used to grey "Créer la clé" out, and Enter did nothing.
  it('says that a key needs a permission, on Enter, and puts the focus on the first box', async () => {
    mount();
    await settle();
    await click(buttonSaying(label('apiKeys.new')));
    const name = root.querySelector<HTMLInputElement>('#apikey-name')!;
    await type(name, 'Import');
    expect(buttonSaying(label('apiKeys.create')).disabled).toBe(false);

    expect(name.form).not.toBeNull();
    await act(async () => name.form!.requestSubmit());

    expect(post).not.toHaveBeenCalled();
    expect(says(label('apiKeys.scopesMissing'))).toBe(true);
    expect(document.activeElement).toBe(scopeBox('accounts:read'));
  });

  it('revokes the key the button names, and not the one beside it', async () => {
    keys = [READER, WRITER];
    mount();
    await settle();

    // Two identical "Révoquer" labels, so the accessible name is what tells a
    // reader which key each one ends.
    const revokes = [...root.querySelectorAll('button')].filter(
      (b) => b.textContent?.trim() === label('apiKeys.revoke'),
    );
    expect(revokes.map((b) => b.getAttribute('aria-label'))).toEqual([
      i18n.t('settings:apiKeys.revokeNamed', { name: READER.name }),
      i18n.t('settings:apiKeys.revokeNamed', { name: WRITER.name }),
    ]);

    del.mockImplementation(() => {
      keys = [READER];
      return Promise.resolve({});
    });
    await click(revokes[1]!);
    await settle();

    // It asks first, naming the key and what revoking it breaks.
    expect(del).not.toHaveBeenCalled();
    const dialog = document.querySelector<HTMLElement>('[role=dialog]')!;
    expect(dialog.textContent).toContain(WRITER.name);
    expect(dialog.textContent).toContain(WRITER.prefix);
    expect(dialog.textContent).toContain(label('apiKeys.revokeBody'));
    await click(
      [...dialog.querySelectorAll('button')].find(
        (b) => b.textContent?.trim() === label('apiKeys.revoke'),
      )!,
    );
    await settle();

    expect(del).toHaveBeenCalledWith(`/api-keys/${WRITER.id}`);
    expect(document.querySelector('[role=dialog]')).toBeNull();
    expect(says(label('apiKeys.reachWrite'))).toBe(false);
    expect(says(label('apiKeys.reachRead'))).toBe(true);
  });

  it('asks before deleting a provider key, and deletes it once confirmed', async () => {
    let stored = [
      {
        provider: 'moralis',
        label: null,
        hint: '3456',
        configured: true,
        readable: true,
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
    ];
    get.mockImplementation((path: string) =>
      Promise.resolve(path === '/credentials' ? stored : []),
    );
    del.mockImplementation(() => {
      stored = [];
      return Promise.resolve({});
    });
    mount();
    await settle();

    await click(buttonSaying(label('credential.remove')));
    expect(del).not.toHaveBeenCalled();
    const dialog = document.querySelector<HTMLElement>('[role=dialog]')!;
    expect(dialog.textContent).toContain(label('providers.moralis.name'));
    expect(dialog.textContent).toContain('3456');

    await click(
      [...dialog.querySelectorAll('button')].find(
        (b) => b.textContent?.trim() === label('credential.remove'),
      )!,
    );
    await settle();

    expect(del).toHaveBeenCalledWith('/credentials/moralis');
    expect(document.querySelector('[role=dialog]')).toBeNull();
    expect(says(label('credential.notConfigured'))).toBe(true);
  });

  it('takes the bank key as a file beside its application, and only once bank sync is offered', async () => {
    mount();
    await settle();
    expect(says(label('providers.enablebanking.name'))).toBe(false);
    cleanup();

    let stored: unknown[] = [];
    get.mockImplementation((path: string) =>
      Promise.resolve(path === '/bank-sync' ? { enabled: true, accounts: [] } : stored),
    );
    put.mockReset();
    put.mockImplementation(() => {
      stored = [
        {
          provider: 'enablebanking',
          label: 'app-id-0001',
          hint: null,
          configured: true,
          readable: true,
          updatedAt: '2026-01-01T00:00:00.000Z',
        },
      ];
      return Promise.resolve({});
    });
    mount();
    await settle();
    expect(says(label('providers.enablebanking.name'))).toBe(true);
    await type(root.querySelector('#cred-enablebanking-app')!, 'app-id-0001');
    const file = root.querySelector<HTMLInputElement>('input[type=file]')!;
    const pick = async (body: string, name: string) => {
      Object.defineProperty(file, 'files', { value: [new File([body], name)], configurable: true });
      await act(async () => file.dispatchEvent(new Event('change', { bubbles: true })));
      await settle();
    };

    await pick('not a key', 'notes.pem');
    expect(says('notes.pem')).toBe(true);
    expect(says(label('credential.pemNotKey'))).toBe(true);
    await act(async () => fireEvent.submit(file.closest('form')!));
    expect(put).not.toHaveBeenCalled();

    await pick('-----BEGIN PRIVATE KEY-----', 'key.pem');
    expect(says('key.pem')).toBe(true);
    expect(says(label('credential.pemReady'))).toBe(true);
    // jsdom checks `required` against its own file list, which a test cannot fill.
    await act(async () => fireEvent.submit(file.closest('form')!));
    await settle();
    expect(put).toHaveBeenCalledWith('/credentials/enablebanking', {
      value: '-----BEGIN PRIVATE KEY-----',
      label: 'app-id-0001',
    });

    // Saved: the application and the key's end, never the file, and no form until Replace.
    expect(says(label('credential.pemSaved'))).toBe(true);
    expect(says('app-id-0001')).toBe(true);
    expect(says(label('credential.pemStored'))).toBe(true);
    expect(says(label('credential.configuredBare'))).toBe(true);
    expect(says('••••')).toBe(false);
    expect(root.querySelector('input[type=file]')).toBeNull();
    await click(buttonSaying(label('credential.replace')));
    expect(root.querySelector('input[type=file]')).not.toBeNull();
    expect(root.querySelector<HTMLInputElement>('#cred-enablebanking-app')!.value).toBe(
      'app-id-0001',
    );
  });
});

/**
 * "Pour éviter un leak d'une vraie clé d'un user."
 *
 * Two different leaks live on this tab and both are locked. Minting an API key on the
 * demonstration account hands the next visitor a live credential against it. And the
 * provider field below takes the reader's own Moralis key: typed into an
 * account whose password is public, a real key would be stored where anyone can reach
 * it. The second is the one that costs the visitor rather than the demonstration, which
 * is why the field is locked and not merely the button above it.
 */
describe('the keys on the demonstration account', () => {
  it('shows both halves and lets neither be reached', async () => {
    isDemo = true;
    keys = [READER];
    mount();
    await settle();

    // Both halves of the tab still say what they are for.
    expect(says(i18n.t('settings:apiKeys.title'))).toBe(true);
    expect(says(i18n.t('settings:apiKeys.new'))).toBe(true);
    expect(root.querySelector('input[type=password]')).not.toBeNull();
    // One marker on the API keys card and one on the provider card.
    expect(root.querySelectorAll('[inert]')).toHaveLength(2);
    expect(reachable(root)).toEqual([]);
  });

  it('changes nothing for an ordinary account', async () => {
    isDemo = false;
    keys = [READER];
    mount();
    await settle();

    expect(root.querySelector('[inert]')).toBeNull();
    expect(reachable(root)).toContain(buttonSaying(i18n.t('settings:apiKeys.new')));
  });
});
