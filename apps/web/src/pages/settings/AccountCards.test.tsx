import { readFileSync } from 'node:fs';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import i18n from '../../i18n';
import { installLocalStorage } from '../../test/localStorage';
import { installMatchMedia } from '../../test/matchMedia';
import { reachable } from '../../test/inert';
import { backupFileName } from '../../lib/backup';
import { queryClient } from '../../lib/queryClient';
import { resetAchievements } from '../../lib/achievements';
import { achievementsFixture } from '../../test/achievements';
import { AchievementToasts } from '../../components/progress/AchievementToasts';
import { Progression } from '../Progression';
import { setDemoSession } from '../../lib/demoSession';
import { asRead } from '../../test/text';

installLocalStorage();
installMatchMedia();

const refresh = vi.fn();

// Only the transport is replaced: `ApiError` stays the real class, so a refusal
// raised here is shaped exactly like one the card would meet.
const { get, post, patch, del } = await import('../../test/doubles/api');

// The download itself is the browser's business; what this file is about is the
// request that produced it.
const { downloadBlob: downloaded } = await import('../../test/doubles/download');
/**
 * Flipped by the suites that sign in as the demonstration visitor. Said twice because
 * the application says it twice: `AuthProvider` hands the flag to the components
 * through context and publishes it to `lib/demoSession` for the plain functions, and a
 * stubbed session renders neither.
 */
let demo = false;
const reading = (value: boolean) => {
  demo = value;
  setDemoSession(value);
};

const { stubSession } = await import('../../test/doubles/auth');
let avatarColor: string | undefined;
let pendingEmail: string | undefined;
stubSession(() => ({
  user: { username: 'ada', email: 'ada@exemple.fr', isDemo: demo, avatarColor, pendingEmail },
  refresh,
}));
const { ProfileCard } = await import('./ProfileCard');
const { PasswordCard } = await import('./PasswordCard');
const { DataCard } = await import('./DataCard');
const { DangerZoneCard } = await import('./DangerZone');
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
  reading(false);
  patch.mockReset();
  post.mockReset();
  get.mockReset();
  del.mockReset();
  refresh.mockReset();
  downloaded.mockReset();
});

describe('the username on a phone keyboard', () => {
  it('is never capitalised as it is typed', () => {
    mount();
    const field = screen.getByLabelText(i18n.t('settings:profile.username'));
    expect(field.getAttribute('autocapitalize')).toBe('none');
  });
});

/**
 * The address is where a reset link goes, so the card asks for the password the moment it
 * differs, and says the change waits on the link rather than claiming it is done.
 */
describe('changing the address on the profile card', () => {
  it('asks for the password, sends it, and says where the link went', async () => {
    get.mockResolvedValue({ enabled: false, recoveryCodesLeft: 0 });
    patch.mockResolvedValue({ email: 'ada@exemple.fr', pendingEmail: 'ada@nouveau.fr' });
    mount();
    const label = i18n.t('settings:profile.currentPassword');
    const button = screen.getByRole('button', {
      name: i18n.t('settings:profile.save'),
    }) as HTMLButtonElement;
    expect(screen.queryByLabelText(label)).toBe(null);

    typeInto(screen.getByLabelText(i18n.t('settings:profile.email')), 'ada@nouveau.fr');
    expect(button.disabled).toBe(true);
    typeInto(screen.getByLabelText(label), 'secret');
    await act(async () => {
      button.click();
    });

    expect(patch).toHaveBeenCalledWith('/auth/me', {
      username: 'ada',
      email: 'ada@nouveau.fr',
      currentPassword: 'secret',
    });
    const status = await screen.findByRole('status');
    expect(status.textContent).toBe(
      i18n.t('settings:profile.confirmSent', { email: 'ada@nouveau.fr' }),
    );
    expect(
      (screen.getByLabelText(i18n.t('settings:profile.email')) as HTMLInputElement).value,
    ).toBe('ada@exemple.fr');
  });
});

describe('an address change waiting for its link', () => {
  afterEach(() => {
    pendingEmail = undefined;
  });

  it('can be dropped from the card', async () => {
    pendingEmail = 'ada@nouveau.fr';
    del.mockResolvedValue(undefined);
    mount();
    await act(async () => {
      screen.getByRole('button', { name: i18n.t('settings:profile.pendingCancel') }).click();
    });
    expect(del).toHaveBeenCalledWith('/auth/me/pending-email');
    expect(refresh).toHaveBeenCalled();
    expect((await screen.findByRole('status')).textContent).toBe(
      i18n.t('settings:profile.pendingCancelled'),
    );
  });

  it('stays on the card, with its cancel, after another field was saved', async () => {
    pendingEmail = 'ada@nouveau.fr';
    patch.mockResolvedValue({ email: 'ada@exemple.fr', pendingEmail: 'ada@nouveau.fr' });
    await save();

    expect((await screen.findByRole('status')).textContent).toBe(i18n.t('settings:profile.saved'));
    expect(
      screen.getByRole('button', { name: i18n.t('settings:profile.pendingCancel') }),
    ).toBeTruthy();
  });

  it('forgets the last outcome at the next edit', async () => {
    patch.mockResolvedValue({});
    await save();
    await screen.findByRole('status');
    await act(async () =>
      typeInto(screen.getByLabelText(i18n.t('settings:profile.username')), 'ada'),
    );
    expect(screen.queryByRole('status')).toBeNull();
  });
});

describe('the avatar on the profile card', () => {
  it('sends the icon and the colour picked, and nothing else changes', async () => {
    patch.mockResolvedValue({ email: 'ada@exemple.fr', pendingEmail: null });
    mount();
    await act(async () => {
      screen.getByLabelText(i18n.t('settings:profile.avatar.icons.Rocket')).click();
      screen.getByLabelText(i18n.t('settings:profile.avatar.colors.gold')).click();
    });
    await act(async () => {
      screen.getByRole('button', { name: i18n.t('settings:profile.save') }).click();
    });
    expect(patch).toHaveBeenCalledWith('/auth/me', {
      username: 'ada',
      email: 'ada@exemple.fr',
      avatarIcon: 'Rocket',
      avatarColor: 'gold',
    });
  });

  it('reads a colour no longer offered as the main one, and leaves it alone on a rename', async () => {
    avatarColor = 'livret';
    try {
      patch.mockResolvedValue({ email: 'ada@exemple.fr', pendingEmail: null });
      mount();
      const main = screen.getByLabelText(i18n.t('settings:profile.avatar.colors.brand'));
      expect((main as HTMLInputElement).checked).toBe(true);
      typeInto(screen.getByLabelText(i18n.t('settings:profile.username')), 'ada2');
      await act(async () => {
        screen.getByRole('button', { name: i18n.t('settings:profile.save') }).click();
      });
      expect(patch).toHaveBeenCalledWith('/auth/me', { username: 'ada2', email: 'ada@exemple.fr' });
    } finally {
      avatarColor = undefined;
    }
  });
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
 * One button, and it takes everything. A card asking for `personal` sends a reader who
 * thought they were taking their backup away without their daily snapshots, their price
 * history and their achievement dates, with nothing on the screen saying so. The scope is
 * not a detail of the URL here: it is the difference between a backup and a partial one.
 */
describe('the export button takes the whole backup', () => {
  function card() {
    return render(
      <QueryClientProvider client={new QueryClient()}>
        <DataCard />
      </QueryClientProvider>,
    );
  }

  /** The radio of an option, which is the control and not only a word. */
  const optionOf = (title: string) =>
    screen.getByRole('radio', { name: title }) as HTMLInputElement;

  /**
   * The whole box: the frame that carries the border, the description and, on the sealed
   * side, the passphrase field. `data-shape` rather than a role, the box being a radio
   * inside a label and the frame not the element a screen reader reaches.
   */
  const boxOf = (shape: 'backup-plain' | 'backup-sealed') =>
    document.querySelector(`[data-shape="${shape}"]`) as HTMLElement;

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
      const box = boxOf('backup-plain');
      // The four a "no secret" sentence hides, and the wallet addresses that filing
      // them under "does not contain" hides too, while accounts.service.ts writes them
      // in the clear and data-io.service.ts exports them.
      for (const key of ['data.plainHas1', 'data.plainHas2', 'data.plainHas3', 'data.plainHas4']) {
        expect(box.textContent, `${lng} ${key}`).toContain(i18n.t(`settings:${key}`));
      }
      cleanup();
    }
    await act(async () => {});
  });

  /**
   * The claim this card must never make.
   *
   * A wallet address is not a stored secret. `AccountsService.create` writes it in the
   * clear on `Account.connectorMeta` (accounts.service.ts:118), secret-crypto.service.ts
   * says so above the list of what it does encrypt, and `export()` copies the column
   * into `accounts` (data-io.service.ts:516) for both shapes of file. So the plain file
   * holds it, and a card saying the opposite ("does not contain: your wallet addresses")
   * has somebody mail the file to themselves, where an address ties them to a public
   * balance that no passphrase taken later can take back.
   *
   * The passphrase buys the `secrets` block and nothing else, which today is the
   * `Credential` table, which is the Moralis key and whatever an older build left there.
   */
  it('puts the wallet addresses in the plain box and keeps them out of what a passphrase adds', async () => {
    for (const lng of ['fr', 'en']) {
      await act(async () => {
        await i18n.changeLanguage(lng);
      });
      card();
      const plain = boxOf('backup-plain');
      const sealed = boxOf('backup-sealed');
      const addresses = i18n.t('settings:data.plainHas1');

      // In the plain box, and under "contains" rather than under "does not contain".
      const has = [...plain.querySelectorAll('li')].filter(
        (li) => li.querySelector('span[aria-hidden]')?.textContent === '+',
      );
      expect(
        has.map((li) => li.textContent ?? ''),
        `${lng}`,
      ).toSatisfy((items: string[]) => items.some((x) => x.includes(addresses)));
      expect(i18n.t('settings:data.plainLacks1'), lng).not.toMatch(/portefeuille|wallet/i);
      expect(i18n.t('settings:data.plainLacks2'), lng).not.toMatch(/portefeuille|wallet/i);

      // The sealed box may say the addresses are in there too, because they are, but
      // never as something the passphrase adds: that line is the provider keys.
      expect(i18n.t('settings:data.sealedHas2'), lng).not.toMatch(/portefeuille|wallet/i);
      expect(sealed.textContent, lng).toContain(i18n.t('settings:data.sealedHas1'));
      cleanup();
    }
    await act(async () => {});
  });

  it('gives the sealed box the reason a passphrase is worth buying', () => {
    // Restoring elsewhere is what the envelope buys, because the secrets travel
    // decrypted inside it and stop depending on this instance's key. The old
    // paragraph never said it, and it is the only argument that answers "why bother".
    card();
    expect(boxOf('backup-sealed').textContent).toContain(i18n.t('settings:data.sealedHas3'));
  });

  /** A box's chips, in the order they are drawn. */
  const signsOf = (shape: 'backup-plain' | 'backup-sealed') => [
    ...boxOf(shape).querySelectorAll('li > span[aria-hidden]'),
  ];

  /**
   * What the colour of the signs says, and what it may not say.
   *
   * The + and the - say present and absent. The picked box paints them --positive and
   * --negative, which carries polarity of contents and nothing more: read as a verdict
   * the same mapping would lie both ways at once, the plain file's first + being its
   * wallet addresses, the worst thing on the card, and the sealed file's - being a
   * passphrase nobody can recover. The word above each list is what names it.
   *
   * What this test keeps is the consequence: the glyph stays written in every chip and
   * every list stays identifiable with the colour taken away. The sign was never the
   * colour's to carry.
   */
  it('marks present and absent by a glyph, with the colour on top and never instead', () => {
    card();

    // The box picked on load is the plain one, so that is the one painted.
    const plain = signsOf('backup-plain');
    expect(plain.map((s) => s.textContent)).toEqual(['+', '+', '+', '+', '+', '-', '-']);
    for (const s of plain) {
      expect(s.className, s.textContent ?? '').toMatch(
        s.textContent === '+' ? /\bbg-positive\b/ : /\bbg-negative\b/,
      );
    }
    // A sign never takes the other one's token.
    expect(plain.filter((s) => /\bbg-negative\b/.test(s.className)).length).toBe(2);

    // The box not taken keeps the grey chip it had: nothing greyed out, nothing painted,
    // and none of its elements reaches for either token.
    const sealed = signsOf('backup-sealed');
    expect(sealed.map((s) => s.textContent)).toEqual(['+', '+', '+', '-']);
    for (const s of sealed) {
      expect(s.className, s.textContent ?? '').toMatch(/\bbg-surface-2\b/);
    }
    for (const el of boxOf('backup-sealed').querySelectorAll('*')) {
      expect(el.className, el.textContent ?? '').not.toMatch(/positive|negative/);
    }
    expect(boxOf('backup-sealed').className).not.toMatch(/opacity|text-ink-faint/);

    // And the chips keep one shape on both sides: only the ground and the glyph's ink
    // change, so taking the colour away leaves no two different drawings.
    const shape = (el: Element) =>
      el.className
        .split(/\s+/)
        .filter((c) => !/^(bg|text)-/.test(c))
        .join(' ');
    expect(new Set([...plain, ...sealed].map(shape)).size).toBe(1);
  });

  /** The colour follows the box that is picked, not the plain one. */
  it('moves the colour to the box the export button is about to write', async () => {
    card();
    await act(async () => {
      optionOf(i18n.t('settings:data.sealedTitle')).click();
    });

    for (const s of signsOf('backup-sealed')) {
      expect(s.className, s.textContent ?? '').toMatch(
        s.textContent === '+' ? /\bbg-positive\b/ : /\bbg-negative\b/,
      );
    }
    for (const s of signsOf('backup-plain')) {
      expect(s.className, s.textContent ?? '').toMatch(/\bbg-surface-2\b/);
    }
  });

  /** Picks the sealed box, which is the control rather than its description. */
  async function turnEncryptionOn() {
    await act(async () => {
      optionOf(i18n.t('settings:data.sealedTitle')).click();
    });
  }

  const passphraseField = () =>
    screen.queryByLabelText(i18n.t('settings:data.passphraseLabel')) as HTMLInputElement | null;

  /**
   * The trap, and why the reader picks rather than leaves a field empty.
   *
   * With the field always shown, leaving it empty produces a plain file: the mode is
   * never chosen, it is deduced from an inaction. Once the reader picks, that silence
   * becomes dangerous: somebody who takes the sealed option, types nothing by
   * distraction and downloads believes they hold an encrypted backup and holds a bare
   * file carrying their salary, their date of birth and every one of their accounts. The
   * export has to refuse, and say what to do.
   */
  it('refuses to export when the sealed option is picked and the passphrase empty', async () => {
    post.mockResolvedValue({ scope: 'full' });
    card();
    await turnEncryptionOn();

    await act(async () => {
      screen.getByRole('button', { name: i18n.t('settings:data.export') }).click();
    });

    // Nothing was sent, and nothing landed on the disk.
    expect(post).not.toHaveBeenCalled();
    expect(downloaded).not.toHaveBeenCalled();
    // And the refusal says what to do rather than stating a fact.
    expect(screen.getByRole('alert').textContent).toBe(i18n.t('settings:data.passphraseRequired'));
  });

  it('takes the reader into the refused field, so they have something to do', async () => {
    post.mockResolvedValue({ scope: 'full' });
    card();
    await turnEncryptionOn();
    await act(async () => {
      screen.getByRole('button', { name: i18n.t('settings:data.export') }).click();
    });
    expect(document.activeElement).toBe(passphraseField());
    expect(passphraseField()!.getAttribute('aria-invalid')).toBe('true');
  });

  it('exports on Enter from the passphrase, through the same checks as the button', async () => {
    post.mockResolvedValue({ scope: 'full' });
    card();
    await turnEncryptionOn();
    // jsdom has no implicit submission: what Enter does is submit the field's own form.
    await act(async () => passphraseField()!.form!.requestSubmit());
    expect(post).not.toHaveBeenCalled();
    expect(screen.getByRole('alert').textContent).toBe(i18n.t('settings:data.passphraseRequired'));
  });

  it('treats whitespace alone as no passphrase at all', async () => {
    post.mockResolvedValue({ scope: 'full' });
    card();
    await turnEncryptionOn();
    typeInto(passphraseField()!, '          ');
    await act(async () => {
      screen.getByRole('button', { name: i18n.t('settings:data.export') }).click();
    });
    expect(post).not.toHaveBeenCalled();
  });

  it('refuses a passphrase long enough yet guessable, and sends a strong one', async () => {
    post.mockResolvedValue({ scope: 'full' });
    card();
    await turnEncryptionOn();
    const exportButton = () => screen.getByRole('button', { name: i18n.t('settings:data.export') });

    typeInto(passphraseField()!, 'motdepasse12345');
    await act(async () => exportButton().click());
    const refusal = await screen.findByRole('alert', {}, { timeout: 5000 });
    expect(refusal.textContent).toBe(i18n.t('settings:data.passphraseWeak', { score: 2, max: 4 }));
    expect(post).not.toHaveBeenCalled();

    typeInto(passphraseField()!, 'moules-frites-a-quai-1867');
    await act(async () => exportButton().click());
    await vi.waitFor(() =>
      expect(post).toHaveBeenCalledWith(
        '/data/export',
        expect.objectContaining({ passphrase: 'moules-frites-a-quai-1867' }),
      ),
    );
  });

  /**
   * The default, which stays the plain file.
   *
   * Nobody should meet a mandatory passphrase without having asked for one: the plain box
   * is ticked on the first render, and the field does not exist.
   */
  it('opens on the readable file, with no field to fill', () => {
    card();
    expect(optionOf(i18n.t('settings:data.plainTitle')).checked).toBe(true);
    expect(optionOf(i18n.t('settings:data.sealedTitle')).checked).toBe(false);
    expect(passphraseField()).toBeNull();
  });

  /**
   * The two boxes are a radio group and not two clickable areas.
   *
   * Four things come out of that structure, and writing them by hand means losing them
   * one at a time: one tab stop for the pair, the arrows moving between them, space to
   * pick, and the "1 of 2" announced with the label and the state. This test holds the
   * structure, since the structure gives the rest; the keyboard walk itself is checked in
   * Chromium, jsdom implementing neither a radio group's arrows nor a visible focus.
   */
  it('is a named radio group, and not two clickable regions', () => {
    card();
    const group = screen.getByRole('radiogroup', { name: i18n.t('settings:data.shapeLegend') });
    const options = [
      optionOf(i18n.t('settings:data.plainTitle')),
      optionOf(i18n.t('settings:data.sealedTitle')),
    ];
    // Two radios of one group: `name` is what makes the arrows and the mutual exclusion,
    // and without it there are two checkboxes side by side.
    expect(new Set(options.map((o) => o.name)).size).toBe(1);
    for (const option of options) {
      expect(group.contains(option)).toBe(true);
      // Hidden from the eye and never from the tree: `hidden` or absence would take the
      // keyboard away with the appearance.
      expect(option.className).toContain('sr-only');
      // The box's detail follows the label as a description rather than being
      // annonce en entier avant « selectionne, 1 sur 2 ».
      expect(option.getAttribute('aria-describedby')).toMatch(/-lists .*-note$/);
    }
  });

  /**
   * The same argument as the radio above, on the control that restores a backup.
   *
   * It was `hidden`, which Tailwind writes as `display: none`, so the input was in no tab
   * order and in no accessible tree: sixty tab presses never reached it, and a reader
   * without a mouse could not restore a backup at all. The words stayed on screen, so
   * nothing looked wrong.
   *
   * The class is what is asserted here because jsdom computes no Tailwind: whether the
   * tab lands on it, whether Enter opens the file chooser and whether the ring is drawn
   * are checked in Chromium by `tools/keyboard.mjs`, whose own section for this shape of
   * defect was written with it.
   */
  it('keeps the import input reachable rather than taking it out of the page', () => {
    card();
    const file = screen.getByLabelText(i18n.t('settings:data.import'), {
      selector: 'input[type=file]',
    });
    expect(file.className).toContain('sr-only');
    expect(file.className.split(/\s+/)).not.toContain('hidden');
    // The ring the one-pixel input cannot draw itself, worn by the label that wraps it.
    expect(file.closest('label')?.className).toContain('has-[:focus-visible]:outline-2');
  });

  it('reveals the field inside the sealed option, and not under both', async () => {
    card();
    await turnEncryptionOn();
    const champ = passphraseField();
    expect(champ).not.toBeNull();
    // The field belongs to the option: putting it inside is what makes the link
    // evident sans qu'aucune fleche ne l'explique.
    expect(boxOf('backup-sealed').contains(champ)).toBe(true);
    expect(boxOf('backup-plain').contains(champ)).toBe(false);
  });

  /**
   * What the field must not do.
   *
   * Revealing a field far from its control without taking the keyboard there is a half
   * measure, which is why a switch would move focus into it. Here that would be a fault:
   * in a radio group the arrows move between options, and stealing focus on arriving at
   * the sealed box would shut the reader inside a text field no arrow brings back to the
   * plain one. The field is the next tab stop instead, which is exactly why it sits
   * there.
   */
  it('does not steal the focus, so the arrow keys keep working', async () => {
    card();
    const scellee = optionOf(i18n.t('settings:data.sealedTitle'));
    await act(async () => {
      scellee.focus();
      scellee.click();
    });
    expect(passphraseField()).not.toBeNull();
    expect(document.activeElement).toBe(scellee);
  });

  it('does not keep a passphrase the reader has put away', async () => {
    // Switching off and exporting has to give a plain file, with no value left in state
    // reaching the server anyway.
    post.mockResolvedValue({ scope: 'full' });
    card();
    await turnEncryptionOn();
    typeInto(passphraseField()!, 'moules-frites-a-quai-1867');
    await act(async () => {
      optionOf(i18n.t('settings:data.plainTitle')).click();
    });
    expect(passphraseField()).toBeNull();

    await act(async () => {
      screen.getByRole('button', { name: i18n.t('settings:data.export') }).click();
    });
    expect(post).toHaveBeenCalledWith('/data/export', { scope: 'full', passphrase: undefined });
  });

  it('promotes whichever of the two boxes describes the file about to be written', async () => {
    card();
    const claire = () => boxOf('backup-plain');
    const scellee = () => boxOf('backup-sealed');

    // The word says it, and not the colour alone.
    expect(claire().textContent).toContain(i18n.t('settings:data.boxActive'));
    expect(scellee().textContent).not.toContain(i18n.t('settings:data.boxActive'));

    // And the border really tells the two apart. Set on the element, because index.css
    // ends on an unlayered `* { border-color: var(--line) }` that beats everything
    // layered: through the `border-brand` class the two boxes come out the same colour in
    // Chromium and the highlight does not exist.
    expect(claire().style.borderColor).toBe('var(--brand)');
    expect(scellee().style.borderColor).toBe('');
    // The second pixel, and it is what carries the choice where the hue cannot: in
    // high-contrast, --brand and --line are the same black (1.03:1, measured in
    // backupChoiceContrast.test.ts), so the thickness is all that is left. A ring rather
    // than a 2px border: changing one's mind must not shift the layout.
    expect(claire().style.boxShadow).toBe('0 0 0 1px var(--brand)');
    expect(scellee().style.boxShadow).toBe('');

    await turnEncryptionOn();
    expect(scellee().style.borderColor).toBe('var(--brand)');
    expect(scellee().style.boxShadow).toBe('0 0 0 1px var(--brand)');
    expect(claire().style.borderColor).toBe('');
    expect(claire().style.boxShadow).toBe('');
    expect(scellee().textContent).toContain(i18n.t('settings:data.boxActive'));
    // The other stays readable rather than greyed out, the comparison being the point:
    // its text is still there, and nothing dims it.
    expect(claire().textContent).toContain(i18n.t('settings:data.plainHas2'));
    expect(claire().className).not.toMatch(/opacity|grayscale/);
  });

  /**
   * The twin, looked for and not found.
   *
   * A restore reads a sealed file and asks for the passphrase, so the same ambiguity as
   * the export is worth fearing. It is not there, for a reason of shape: on the export an
   * empty field is a legitimate request for a plain file, which the server honours with a
   * 200 and a download, so silence produces the wrong file. On a restore an empty
   * passphrase produces nothing at all: the button does not fire. The worst case there is
   * an inert button with no explanation, which is a nuisance rather than a backup
   * believed to be encrypted. This test holds that property, since it is what makes the
   * case harmless.
   */
  it('never restores a sealed file with an empty passphrase', async () => {
    card();
    const file = screen.getByLabelText(i18n.t('settings:data.import'), {
      selector: 'input[type=file]',
    }) as HTMLInputElement;
    await act(async () => {
      Object.defineProperty(file, 'files', {
        configurable: true,
        value: [new File([JSON.stringify({ badlenEncryptedBackup: 1 })], 'b.json')],
      });
      file.dispatchEvent(new Event('change', { bubbles: true }));
    });

    const ouvrir = screen.getByRole('button', { name: i18n.t('settings:data.openAndRestore') });
    expect((ouvrir as HTMLButtonElement).disabled).toBe(true);
    await act(async () => {
      ouvrir.click();
    });
    expect(post).not.toHaveBeenCalled();
  });

  it('carries the passphrase and the password the reader typed, and never in the path', async () => {
    post.mockResolvedValue({ badlenEncryptedBackup: 1 });
    card();
    await turnEncryptionOn();
    typeInto(passphraseField()!, 'moules-frites-a-quai-1867');
    typeInto(screen.getByLabelText(i18n.t('settings:profile.currentPassword')), 'secret');
    await act(async () => {
      screen.getByRole('button', { name: i18n.t('settings:data.export') }).click();
    });

    expect(post).toHaveBeenCalledWith('/data/export', {
      scope: 'full',
      passphrase: 'moules-frites-a-quai-1867',
      password: 'secret',
    });
    expect(post.mock.calls[0]![0]).not.toContain('moules');
  });
});

/**
 * The name the file lands under, from all three buttons that write one.
 *
 * They take the same full-scope backup, so they must not disagree about its name: one
 * writing `badlen-export-…` where the others write `badlen-backup-…`, for bytes that are
 * identical, makes the name say which button was pressed. And a name that says nothing
 * about whether a passphrase sealed the file leaves out the one property whose loss has
 * no recourse.
 */
describe('the name of the backup file', () => {
  const nameWritten = () => downloaded.mock.calls.at(-1)![0] as string;

  async function exportFrom(card: () => void) {
    card();
    await act(async () => {
      screen.getByRole('button', { name: i18n.t('settings:data.export') }).click();
    });
  }

  const dataCard = () =>
    render(
      <QueryClientProvider client={new QueryClient()}>
        <DataCard />
      </QueryClientProvider>,
    );

  it('writes badlen-export, stamped, when the file is readable', async () => {
    post.mockResolvedValue({ scope: 'full' });
    await exportFrom(dataCard);
    expect(nameWritten()).toMatch(/^badlen-export-\d{4}-\d{2}-\d{2}_\d{2}-\d{2}-\d{2}\.json$/);
  });

  it('adds the sealed marker when a passphrase seals the file', async () => {
    post.mockResolvedValue({ badlenEncryptedBackup: 1 });
    dataCard();
    await act(async () => {
      screen.getByRole('radio', { name: i18n.t('settings:data.sealedTitle') }).click();
    });
    typeInto(
      screen.getByLabelText(i18n.t('settings:data.passphraseLabel')),
      'moules-frites-a-quai-1867',
    );
    await act(async () => {
      screen.getByRole('button', { name: i18n.t('settings:data.export') }).click();
    });

    expect(nameWritten()).toMatch(
      /^badlen-export-\d{4}-\d{2}-\d{2}_\d{2}-\d{2}-\d{2}\.chiffre\.json$/,
    );
    // Sent sealed, and named sealed: the two cannot part, they read the same switch.
    expect(post.mock.calls[0]![1]).toMatchObject({ passphrase: 'moules-frites-a-quai-1867' });
  });

  it('gives the same name to the three buttons that take the same backup', async () => {
    post.mockResolvedValue({ scope: 'full' });
    get.mockImplementation((path: string) =>
      path.includes('deletion')
        ? Promise.resolve({ allowed: true, lastRealUser: false })
        : Promise.resolve({ scope: 'full' }),
    );

    await exportFrom(dataCard);
    const fromCard = nameWritten();
    cleanup();

    render(
      <MemoryRouter>
        <QueryClientProvider client={new QueryClient()}>
          <DangerZoneCard />
        </QueryClientProvider>
      </MemoryRouter>,
    );
    // The card asks the instance whether this account may go before it offers that row's
    // button at all, so the answer has to land first.
    await waitFor(() =>
      expect(
        (
          screen.getByRole('button', {
            name: i18n.t('settings:danger.list.account.action'),
          }) as HTMLButtonElement
        ).disabled,
      ).toBe(false),
    );

    /** Open one row of the danger zone and press the backup button inside it. */
    async function backupFrom(id: 'financial' | 'account') {
      await act(async () => {
        screen.getByRole('button', { name: i18n.t(`settings:danger.list.${id}.action`) }).click();
      });
      await act(async () => {
        screen.getByRole('button', { name: i18n.t('settings:danger.backup') }).click();
      });
      return nameWritten();
    }

    const depuisLEffacement = await backupFrom('financial');
    const depuisLaZoneRouge = await backupFrom('account');

    // Same scope, same bytes, same name: only the stamp may differ between them.
    const sansHorodatage = (n: string) =>
      n.replace(/\d{4}-\d{2}-\d{2}_\d{2}-\d{2}-\d{2}/, '<stamp>');
    expect(sansHorodatage(depuisLEffacement)).toBe(sansHorodatage(fromCard));
    expect(sansHorodatage(depuisLaZoneRouge)).toBe(sansHorodatage(fromCard));
    expect(depuisLaZoneRouge).not.toContain('badlen-backup');
  });

  /**
   * Both names go back in through the same button, which is why the marker is a
   * middle segment and `.json` stays last: the picker filters on the extension, and
   * the restore reads the file rather than its name.
   */
  it('takes both names back through the same file picker', async () => {
    const { container } = dataCard();
    const picker = container.querySelector('input[type=file]') as HTMLInputElement;
    expect(picker.accept).toBe('.json');

    async function choose(name: string, content: unknown) {
      const file = new File([JSON.stringify(content)], name, { type: 'application/json' });
      Object.defineProperty(picker, 'files', { value: [file], configurable: true });
      await act(async () => {
        picker.dispatchEvent(new Event('change', { bubbles: true }));
      });
    }

    post.mockResolvedValue({ restored: {}, encryption: 'plain', skipped: [] });
    await choose(backupFileName(), { schemaVersion: 3, scope: 'full' });
    expect(post).toHaveBeenCalledWith('/data/import', { schemaVersion: 3, scope: 'full' });
    expect(screen.queryByRole('alert')).toBeNull();

    // The sealed one is recognised on its content and asks for its passphrase, which
    // is what "accepted" means for a file nothing can be written from yet.
    await choose(backupFileName({ encrypted: true }), {
      badlenEncryptedBackup: 1,
      kdf: 'argon2id',
    });
    expect(screen.getByText(asRead(i18n.t('settings:data.sealedFileChosen')))).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

/**
 * A restore that came back short says so out loud, and only then.
 *
 * The card has one `role="status"`, and it must not carry the good news alone: a reader
 * on a screen reader then hears the table-by-table count and nothing about the entries
 * the restore declined to write. The list of those entries is on screen and silent, so
 * the whole announcement says "it worked" about a backup that has not come back whole.
 *
 * The count goes into that sentence. The list does not: reading it aloud is long, and it
 * arrives at the one moment nobody wants a paragraph. And the zero case is the reason
 * this is a branch and not an interpolation, since "0 elements not restored" appended to
 * a clean restore is a sentence about a failure that did not happen.
 */
describe('the export and the restore keep their own outcome', () => {
  const dataCard = () =>
    render(
      <QueryClientProvider client={new QueryClient()}>
        <DataCard />
      </QueryClientProvider>,
    ).container;
  const exportButton = () => screen.getByRole('button', { name: i18n.t('settings:data.export') });
  const filePicker = (root: HTMLElement) =>
    root.querySelector('input[type=file]') as HTMLInputElement;
  async function choose(root: HTMLElement, content: string) {
    const picker = filePicker(root);
    Object.defineProperty(picker, 'files', {
      configurable: true,
      value: [new File([content], 'b.json')],
    });
    await act(async () => {
      picker.dispatchEvent(new Event('change', { bubbles: true }));
    });
  }

  it('says a restore refusal on the card, never under the export passphrase', async () => {
    const root = dataCard();
    await act(async () => {
      (
        screen.getByRole('radio', { name: i18n.t('settings:data.sealedTitle') }) as HTMLElement
      ).click();
    });
    await act(async () => exportButton().click());
    await choose(root, 'not json');

    const field = screen.getByLabelText(i18n.t('settings:data.passphraseLabel'));
    expect(field.getAttribute('aria-invalid')).toBeNull();
    expect(screen.getByRole('alert').textContent).toBe(i18n.t('settings:data.invalidJson'));
    expect(screen.getByRole('alert').id).not.toBe('data-passphrase-error');
  });

  it('sends one export for a double click, and holds the button while it runs', async () => {
    let finish!: (v: unknown) => void;
    post.mockImplementation(() => new Promise((r) => (finish = r)));
    dataCard();
    await act(async () => exportButton().click());
    await act(async () => exportButton().click());
    expect(post).toHaveBeenCalledTimes(1);
    expect(exportButton().getAttribute('aria-disabled')).toBe('true');
    await act(async () => finish({ scope: 'full' }));
    expect(exportButton().getAttribute('aria-disabled')).toBeNull();
  });

  it('takes no second file and no cancel while a sealed restore runs', async () => {
    post.mockImplementation(() => new Promise(() => {}));
    const root = dataCard();
    await choose(root, JSON.stringify({ badlenEncryptedBackup: 1 }));
    typeInto(screen.getByLabelText(i18n.t('settings:data.openPassphraseLabel')), 'phrase');
    await act(async () => {
      screen.getByRole('button', { name: i18n.t('settings:data.openAndRestore') }).click();
    });
    expect(filePicker(root).disabled).toBe(true);
    const cancel = screen.getByRole('button', { name: i18n.t('settings:data.cancelSealed') });
    expect((cancel as HTMLButtonElement).disabled).toBe(true);
  });
});

describe('the restore announcement carries the count of what is missing', () => {
  const restoreCard = () =>
    render(
      <QueryClientProvider client={new QueryClient()}>
        <DataCard />
      </QueryClientProvider>,
    );

  /** Feed the card a plain backup and let the import mutation settle. */
  async function restoreWith(skipped: Array<{ what: string; count: number; reason: string }>) {
    post.mockResolvedValue({
      schemaVersion: 3,
      scope: 'full',
      encryption: 'none',
      restored: {},
      skipped,
    });
    const { container } = restoreCard();
    const picker = container.querySelector('input[type=file]') as HTMLInputElement;
    const file = new File([JSON.stringify({ schemaVersion: 3, scope: 'full' })], 'b.json', {
      type: 'application/json',
    });
    Object.defineProperty(picker, 'files', { value: [file], configurable: true });
    await act(async () => {
      picker.dispatchEvent(new Event('change', { bubbles: true }));
    });
    return screen.getByRole('status').textContent ?? '';
  }

  it('names every count the API reports, in both languages', () => {
    const here = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');
    const service = here('../../../../api/src/data-io/data-io.service.ts');
    const block = /restored: \{([^}]*)\}/.exec(service)![1]!;
    const counts = [...block.matchAll(/(\w+): 0/g)].map((m) => m[1]!);
    expect(counts).toContain('lifeEvents');
    for (const lang of ['fr', 'en']) {
      const sentence = (
        JSON.parse(here(`../../i18n/locales/${lang}/settings.json`)) as Record<string, string>
      )['data.imported']!;
      expect(
        counts.filter((c) => !sentence.includes(`{{${c}}}`)),
        lang,
      ).toEqual([]);
    }
  });

  it('says a plain success, with no mention of zero items, when nothing is missing', async () => {
    const annonce = await restoreWith([]);
    expect(annonce).toContain(i18n.t('settings:data.imported', {}));
    expect(annonce).not.toMatch(/0 élément/);
    expect(annonce).not.toContain('non restauré');
  });

  it('agrees in the singular when one item is missing', async () => {
    const annonce = await restoreWith([{ what: 'comptes', count: 1, reason: 'doublon' }]);
    expect(annonce).toContain(i18n.t('settings:data.importedSkipped', { count: 1 }));
    expect(annonce).toContain('1 élément');
    expect(annonce).toContain('n’a pas été restauré');
  });

  it('agrees in the plural, and the list beside it stays legible', async () => {
    const annonce = await restoreWith([
      { what: 'comptes', count: 2, reason: 'doublon' },
      { what: 'cours', count: 7, reason: 'inconnu' },
      { what: 'succes', count: 0, reason: 'obsolete' },
    ]);
    expect(annonce).toContain(i18n.t('settings:data.importedSkipped', { count: 3 }));
    expect(annonce).toContain('3 éléments');
    expect(annonce).toContain('n’ont pas été restaurés');
    // Announced as a number, left on screen as a list: both, and neither instead of the
    // other. The list items are outside the status region, so nothing is read twice.
    const liste = screen.getAllByRole('listitem').map((li) => li.textContent ?? '');
    expect(liste.some((l) => l.includes('cours') && l.includes('inconnu'))).toBe(true);
    expect(screen.getByRole('status').textContent).not.toContain('inconnu');
  });
});

/**
 * The demonstration takes its backup, and the milestone that names it ticks.
 *
 * Reproduced in a browser on 22 August 2026, signed in as the demonstration visitor:
 * pressing "Exporter mes données" answered 403 on `POST /api/data/export`, and the card
 * that had just offered a file painted "La démonstration est en lecture seule" instead.
 * `data_exported` is a tier-4 criterion whose own nudge points at that very button, so
 * the export line stayed grey and tier 4 stayed at 50 % however long the visit lasted.
 * The button had been a GET until the passphrase moved into a body, which is when the
 * demonstration lost it without anyone noticing.
 *
 * Two things have to hold at once, and this walks both: the request goes through,
 * because it writes nothing, and the tick appears without a row being written anywhere.
 * So the export card and the progression screen are mounted side by side on the one
 * query client the plain modules invalidate, which is what a visitor's browser holds.
 */
describe('the demonstration exports, and the milestone that names it ticks', () => {
  /**
   * The eleven criteria the seeded demonstration answers from its own rows, measured
   * against a freshly seeded database. The other thirteen are signals it has to earn
   * during the visit, or writes it is refused: `data_exported` was the only one of the
   * ten signals that no gesture in the browser could reach.
   */
  const SEEDED = [
    'account_created',
    'profile_filled',
    'first_account',
    'account_valued',
    'three_accounts',
    'categorized_10',
    'tracked_3m',
    'categorized_80',
    'accounts_opened_at',
    'categorized_95',
    'tracked_6m',
  ];

  beforeEach(() => {
    reading(true);
    localStorage.clear();
    queryClient.clear();
    // Tier 4 folded is the default (the reader is shown the tier they are on), and the
    // line under test lives in it.
    localStorage.setItem('badlen:progress:openTiers', JSON.stringify({ 4: true }));
    get.mockImplementation((path: string) =>
      path === '/achievements' ? Promise.resolve(achievementsFixture(SEEDED)) : Promise.resolve({}),
    );
  });

  afterEach(() => {
    queryClient.clear();
    localStorage.clear();
  });

  function visit() {
    return render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter>
          <DataCard />
          <Progression />
        </MemoryRouter>
      </QueryClientProvider>,
    );
  }

  /** The criterion's own line on the progression screen. */
  function line() {
    return screen.getByText(i18n.t('progress:items.data_exported.label')).closest('li');
  }

  /**
   * Whether that line reads as earned. The nudge beside a label is drawn only while the
   * criterion is still to do, which is the screen's own way of saying it: an arrow
   * pointing at Settings > Data is what the visitor saw for ever.
   */
  function earned() {
    const nudge = i18n.t('progress:goThere', {
      label: i18n.t('progress:items.data_exported.label'),
    });
    return line()?.querySelector(`[aria-label="${CSS.escape(nudge)}"]`) === null;
  }

  async function pressExport() {
    await act(async () => {
      screen.getByRole('button', { name: i18n.t('settings:data.export') }).click();
    });
  }

  it('ticks the milestone as soon as the file is produced, writing nothing', async () => {
    post.mockResolvedValue({ schemaVersion: 4, scope: 'full' });
    visit();
    await waitFor(() => expect(line()).toBeTruthy());
    expect(earned()).toBe(false);

    await pressExport();

    // The file first: a tick beside a refusal would be worse than no tick at all.
    expect(post).toHaveBeenCalledWith('/data/export', { scope: 'full', passphrase: undefined });
    expect(downloaded).toHaveBeenCalledOnce();
    expect(screen.queryByRole('alert')).toBe(null);
    // And the screen says so on its own, with no reload and no navigation: the store the
    // tick lives in is invisible to the query cache, so it is the refetch that carries it.
    await waitFor(() => expect(earned()).toBe(true));
    // Nothing was reported to the API. The route records this criterion itself for every
    // account it may write to, and the demonstration is not one of them.
    expect(post).toHaveBeenCalledOnce();
  });

  it('ticks nothing when the file is not produced', async () => {
    // The refusal this replaces was exactly this shape. Whatever else refuses the export
    // tomorrow, the milestone must not claim a backup nobody holds.
    post.mockRejectedValue(new ApiError(403, 'La démonstration est en lecture seule'));
    visit();
    await waitFor(() => expect(line()).toBeTruthy());

    await pressExport();

    expect(downloaded).not.toHaveBeenCalled();
    expect((await screen.findByRole('alert')).textContent).toContain('lecture seule');
    expect(earned()).toBe(false);
  });
});

/**
 * The other half of an unlock, and the one nobody was getting here: the card in the
 * corner of the screen that names what the reader has just earned.
 *
 * What is walked here is the demonstration's half: it is sent an empty `unseen` by an
 * API that has no row to put in it and never will, so no gesture of the visit could
 * raise a card, and the tick this module keeps for it is what does.
 *
 * The ordinary account's half moved out of this file, to
 * `apps/web/src/lib/achievementRefresh.test.tsx`. Its row is written by the export
 * route itself, server-side, so what was missing was the browser asking for the answer
 * again, which is not this card's business: the write layer sees the request
 * go through and asks for it, for this gesture and for the twelve others that earn a
 * criterion the API derives. Proving it needs the real transport under `api`, which this
 * file replaces wholesale.
 */
describe('the export announces the achievement it has just earned', () => {
  beforeEach(async () => {
    localStorage.clear();
    queryClient.clear();
    del.mockResolvedValue({ cleared: 0 });
    // The ticks owed a card live in a module, so they outlive a test. Starting the
    // path over is what clears them, and the suite above has just taken an export.
    await resetAchievements();
    post.mockReset();
    get.mockReset();
    del.mockReset();
  });

  afterEach(() => {
    queryClient.clear();
    localStorage.clear();
  });

  /** The export card and the announcer, on the one query client a browser holds. */
  function visit() {
    return render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter>
          <DataCard />
          <AchievementToasts />
        </MemoryRouter>
      </QueryClientProvider>,
    );
  }

  async function pressExport() {
    await act(async () => {
      screen.getByRole('button', { name: i18n.t('settings:data.export') }).click();
    });
  }

  /** The card, read by what it says: the tier heading and the criterion it names. */
  function card() {
    return screen.queryByText(i18n.t('progress:toast.title', { count: 1 }));
  }

  it('congratulates the demonstration visitor, writing nothing', async () => {
    reading(true);
    get.mockImplementation((path: string) =>
      path === '/achievements' ? Promise.resolve(achievementsFixture([])) : Promise.resolve({}),
    );
    post.mockImplementation((path: string) =>
      path === '/data/export'
        ? Promise.resolve({ schemaVersion: 4, scope: 'full' })
        : Promise.resolve({ ok: true }),
    );
    visit();
    await waitFor(() => expect(get).toHaveBeenCalledWith('/achievements'));
    expect(card()).toBe(null);

    await pressExport();

    await waitFor(() => expect(card()).toBeTruthy());
    expect(screen.getByText(i18n.t('progress:items.data_exported.label'))).toBeTruthy();
    // And nothing told to the API, which would only refuse it: the card is dropped in
    // the browser, which is what keeps it from coming back on the next read.
    expect(post).not.toHaveBeenCalledWith('/achievements/seen', { keys: ['data_exported'] });
  });
});

/**
 * The two writing cards of this tab: the name and the email, and the password. Both write
 * to the one account every visitor of the demonstration shares, so either of them
 * succeeding would take the demonstration away from the next reader. The server refuses
 * them, silently as far as this screen can tell.
 *
 * The export card below them is deliberately not locked: it works on the demonstration
 * account, and taking a backup is one of the things a visitor is meant to try.
 */
describe('the account and the password on the demonstration', () => {
  const both = () =>
    render(
      <QueryClientProvider
        client={new QueryClient({ defaultOptions: { mutations: { retry: false } } })}
      >
        <ProfileCard />
        <PasswordCard />
      </QueryClientProvider>,
    );

  it('shows both forms and lets no field of either be reached', () => {
    reading(true);
    const { container } = both();

    // Both cards still name themselves and still show their fields.
    expect(screen.getByText(i18n.t('settings:profile.title'))).toBeTruthy();
    expect(screen.getByText(i18n.t('settings:password.title'))).toBeTruthy();
    expect(
      (screen.getByLabelText(i18n.t('settings:profile.username')) as HTMLInputElement).value,
    ).toBe('ada');
    // One marker per veiled part (avatar, identity fields, save row) and one for the password
    // card, and not a single Tab stop between them.
    expect(screen.getAllByText(i18n.t('demoLock.note'))).toHaveLength(4);
    expect(reachable(container)).toEqual([]);
    expect(patch).not.toHaveBeenCalled();
  });

  it('changes nothing for an ordinary account', () => {
    reading(false);
    const { container } = both();

    expect(container.querySelector('[inert]')).toBeNull();
    expect(screen.queryByText(i18n.t('demoLock.note'))).toBeNull();
    expect(reachable(container)).toContain(
      screen.getByLabelText(i18n.t('settings:profile.username')),
    );
    expect(reachable(container)).toContain(
      screen.getByRole('button', { name: i18n.t('settings:password.submit') }),
    );
  });
});
