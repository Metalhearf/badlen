import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, render, screen } from '@testing-library/react';
import i18n from '../../i18n';
import { installLocalStorage } from '../../test/localStorage';

installLocalStorage();

const patch = vi.fn();
const post = vi.fn();
const refresh = vi.fn();
const downloaded = vi.fn();

// Only the transport is replaced: `ApiError` stays the real class, so a refusal
// raised here is shaped exactly like one the card would meet.
vi.mock('../../lib/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/api')>()),
  api: {
    patch: (path: string, body: unknown) => patch(path, body),
    post: (path: string, body: unknown) => post(path, body),
  },
}));

// The download itself is the browser's business; what this file is about is the
// request that produced it.
vi.mock('../../lib/download', () => ({
  downloadBlob: (filename: string, content: string) => downloaded(filename, content),
}));

vi.mock('../../auth/AuthProvider', () => ({
  useAuth: () => ({ user: { username: 'ada', email: 'ada@exemple.fr' }, refresh }),
}));

const { ProfileCard, DataCard } = await import('./AccountTab');
const { ApiError } = await import('../../lib/api');

/** Write into an input the way the browser does, so React's onChange runs. */
function typeInto(input: HTMLElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
  setter?.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

const mount = () =>
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { mutations: { retry: false } } })}
    >
      <ProfileCard />
    </QueryClientProvider>,
  );

/** Change the username and press Save, then let the mutation settle. */
async function save() {
  mount();
  typeInto(screen.getByLabelText(i18n.t('settings:profile.username')), 'ada-lovelace');
  await act(async () => {
    screen.getByRole('button', { name: i18n.t('settings:profile.save') }).click();
  });
}

beforeAll(async () => {
  await i18n.changeLanguage('fr');
});

afterEach(() => {
  cleanup();
  patch.mockReset();
  post.mockReset();
  refresh.mockReset();
  downloaded.mockReset();
});

/**
 * The same card says both things, in two voices: a refusal interrupts, a save
 * confirms politely. Getting the voices the wrong way round is as bad as having
 * none, so both are pinned here rather than only the failure.
 */
describe('the profile card speaks its outcome', () => {
  it('announces a refusal, with the sentence the server sent', async () => {
    patch.mockRejectedValue(new ApiError(409, 'Cet identifiant est déjà pris'));
    await save();

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toBe('Cet identifiant est déjà pris');
    expect(screen.queryByRole('status')).toBe(null);
  });

  it('announces a save politely, and stops shouting the refusal', async () => {
    patch.mockResolvedValue({});
    await save();

    const status = await screen.findByRole('status');
    expect(status.textContent).toBe(i18n.t('settings:profile.saved'));
    expect(screen.queryByRole('alert')).toBe(null);
  });
});

/**
 * One button, and it takes everything. The card used to ask for `personal`, so a
 * reader who thought they were taking their backup left without their daily
 * snapshots, their price history and their achievement dates, and nothing on the
 * screen said so. The scope is not a detail of the URL here: it is the difference
 * between a backup and a partial one.
 */
describe('the export button takes the whole backup', () => {
  function card() {
    return render(
      <QueryClientProvider client={new QueryClient()}>
        <DataCard />
      </QueryClientProvider>,
    );
  }

  it('asks for the full scope, through a body and not a query string', async () => {
    post.mockResolvedValue({ scope: 'full' });
    card();
    await act(async () => {
      screen.getByRole('button', { name: i18n.t('settings:data.export') }).click();
    });

    // The scope is the decision; the body is what keeps a passphrase out of the URL,
    // and an empty field means no encryption at all rather than an empty passphrase.
    expect(post).toHaveBeenCalledWith('/data/export', {
      scope: 'full',
      passphrase: undefined,
    });
    expect(downloaded).toHaveBeenCalledTimes(1);
  });

  it('carries the passphrase the reader typed, and never in the path', async () => {
    post.mockResolvedValue({ badlenEncryptedBackup: 1 });
    card();
    typeInto(
      screen.getByLabelText(i18n.t('settings:data.passphraseLabel')),
      'moules-frites-a-quai-1867',
    );
    await act(async () => {
      screen.getByRole('button', { name: i18n.t('settings:data.export') }).click();
    });

    expect(post).toHaveBeenCalledWith('/data/export', {
      scope: 'full',
      passphrase: 'moules-frites-a-quai-1867',
    });
    expect(post.mock.calls[0]![0]).not.toContain('moules');
  });
});
