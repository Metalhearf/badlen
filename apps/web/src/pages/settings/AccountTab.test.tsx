import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, render, screen } from '@testing-library/react';
import i18n from '../../i18n';
import { installLocalStorage } from '../../test/localStorage';

installLocalStorage();

const patch = vi.fn();
const post = vi.fn();
const get = vi.fn();
const del = vi.fn();
const refresh = vi.fn();
const downloaded = vi.fn();

// Only the transport is replaced: `ApiError` stays the real class, so a refusal
// raised here is shaped exactly like one the card would meet.
vi.mock('../../lib/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/api')>()),
  api: {
    patch: (path: string, body: unknown) => patch(path, body),
    post: (path: string, body: unknown) => post(path, body),
    get: (path: string) => get(path),
    del: (path: string, body: unknown) => del(path, body),
  },
}));

// The download itself is the browser's business; what this file is about is the
// request that produced it.
vi.mock('../../lib/download', () => ({
  downloadBlob: (filename: string, content: string) => downloaded(filename, content),
}));

vi.mock('../../auth/AuthProvider', () => ({
  useAuth: () => ({ user: { username: 'ada', email: 'ada@exemple.fr', isDemo: false }, refresh }),
}));

const { ProfileCard, DataCard, FinancialWipeCard } = await import('./AccountTab');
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
  get.mockReset();
  del.mockReset();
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

  /**
   * La case entiere, note comprise. Le titre et les deux listes vivent dans le bloc
   * qui prend la hauteur restante, pour que les deux notes s'alignent en bas: la case
   * est donc un cran au-dessus du titre.
   */
  const boxOf = (title: string) =>
    screen.getByRole('heading', { name: title }).parentElement!.parentElement!;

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

  /**
   * The two boxes, and the thing they exist to stop saying.
   *
   * They replace a paragraph that told the reader a file taken without a passphrase
   * "carries no secret". True of provider keys, false of what the reader risks: the
   * plain export holds the investor profile with the salary and the birth date, and
   * the rules that name their merchants. A reader who read "no secret" and mailed the
   * file to themselves had been told the wrong thing by this card.
   */
  it('names what a plain file actually holds, in both languages', async () => {
    for (const lng of ['fr', 'en']) {
      await act(async () => {
        await i18n.changeLanguage(lng);
      });
      card();
      const box = boxOf(i18n.t('settings:data.plainTitle'));
      // The three the old sentence hid behind "no secret".
      for (const key of ['data.plainHas1', 'data.plainHas2', 'data.plainHas3']) {
        expect(box.textContent, `${lng} ${key}`).toContain(i18n.t(`settings:${key}`));
      }
      cleanup();
    }
    await act(async () => {
      await i18n.changeLanguage('fr');
    });
  });

  it('gives the sealed box the reason a passphrase is worth buying', () => {
    // Restoring elsewhere is what the envelope buys, because the secrets travel
    // decrypted inside it and stop depending on this instance's key. The old
    // paragraph never said it, and it is the only argument that answers "why bother".
    card();
    const box = boxOf(i18n.t('settings:data.sealedTitle'));
    expect(box.textContent).toContain(i18n.t('settings:data.sealedHas3'));
  });

  it('marks present and absent without borrowing a verdict from the palette', () => {
    // The + and the - say present and absent. Colouring them --positive/--negative
    // would read as good and bad, and the mapping would be a lie in both directions
    // at once: the plain box's absence is a protection, the sealed box's presence is
    // an exposure. So neither box may reach for either token.
    const { container } = card();
    const boxes = [i18n.t('settings:data.plainTitle'), i18n.t('settings:data.sealedTitle')].map(
      boxOf,
    );
    for (const box of boxes) {
      expect(box.className).not.toMatch(/positive|negative/);
      for (const el of box.querySelectorAll('*')) {
        expect(el.className, el.textContent ?? '').not.toMatch(/positive|negative/);
      }
    }
    // And the signs themselves are drawn the same way, so only the glyph differs.
    const signs = [...container.querySelectorAll('li > span[aria-hidden]')];
    expect(signs.map((s) => s.textContent)).toEqual([
      '+',
      '+',
      '+',
      '+',
      '-',
      '-',
      '+',
      '+',
      '+',
      '-',
    ]);
    expect(new Set(signs.map((s) => s.className)).size).toBe(1);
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

/**
 * The card that erases the figures and keeps the account.
 *
 * Two things are pinned here and they are the two a browser found the hard way. The
 * request, because it is the whole feature and a password does not belong in a URL. And
 * where the dialog is mounted: `animate-rise` leaves a `transform` on every Card, which
 * makes each one a stacking context, so a `z-50` dialog rendered inside this card is
 * painted over by the danger-zone card that follows it and every click on it lands on
 * that card instead. Nothing about it looks wrong in a screenshot; the buttons simply do
 * not respond. So the assertion is structural: the dialog must not be a descendant of the
 * card, which is what the portal guarantees whatever order the cards end up in.
 */
describe('la carte qui efface les donnees financieres', () => {
  function card() {
    return render(
      <QueryClientProvider
        client={new QueryClient({ defaultOptions: { mutations: { retry: false } } })}
      >
        <FinancialWipeCard />
      </QueryClientProvider>,
    );
  }

  /** Opens the confirmation and hands back the card element and the dialog. */
  async function openConfirmation() {
    const { container } = card();
    await act(async () => {
      screen.getByRole('button', { name: i18n.t('settings:wipe.action') }).click();
    });
    return { container, dialog: screen.getByRole('dialog') };
  }

  it('monte sa confirmation hors de la carte, pas dedans', async () => {
    const { container, dialog } = await openConfirmation();
    expect(container.contains(dialog)).toBe(false);
    expect(document.body.contains(dialog)).toBe(true);
  });

  it('n efface rien tant que le mot de passe n est pas saisi', async () => {
    await openConfirmation();
    const confirm = screen.getByRole('button', { name: i18n.t('settings:wipe.confirmAction') });
    expect((confirm as HTMLButtonElement).disabled).toBe(true);
    await act(async () => confirm.click());
    expect(del).not.toHaveBeenCalled();
  });

  it('envoie le mot de passe dans le corps, et jamais dans le chemin', async () => {
    del.mockResolvedValue({ deleted: { accounts: 2, prices: 224 } });
    await openConfirmation();
    typeInto(screen.getByLabelText(i18n.t('settings:danger.passwordLabel')), 'saumon-quai-1867');
    await act(async () => {
      screen.getByRole('button', { name: i18n.t('settings:wipe.confirmAction') }).click();
    });

    expect(del).toHaveBeenCalledWith('/data/financial', { password: 'saumon-quai-1867' });
    expect(del.mock.calls[0]![0]).not.toContain('saumon');
    // And the count comes back on the card, which is where the reader learns how many
    // price points they just lost.
    const status = await screen.findByRole('status');
    expect(status.textContent).toContain('224');
  });

  it('offre la sauvegarde complete depuis la confirmation elle-meme', async () => {
    get.mockResolvedValue({ scope: 'full' });
    await openConfirmation();
    await act(async () => {
      screen.getByRole('button', { name: i18n.t('settings:danger.backup') }).click();
    });
    expect(get).toHaveBeenCalledWith('/data/export?scope=full');
    expect(downloaded).toHaveBeenCalledTimes(1);
  });

  it('dit le refus du serveur sans fermer la confirmation', async () => {
    del.mockRejectedValue(new ApiError(401, 'Mot de passe incorrect'));
    await openConfirmation();
    typeInto(screen.getByLabelText(i18n.t('settings:danger.passwordLabel')), 'pas-le-bon');
    await act(async () => {
      screen.getByRole('button', { name: i18n.t('settings:wipe.confirmAction') }).click();
    });

    expect((await screen.findByRole('alert')).textContent).toBe('Mot de passe incorrect');
    // Still open, so the reader corrects the password rather than starting again.
    expect(screen.getByRole('dialog')).toBeTruthy();
  });
});
