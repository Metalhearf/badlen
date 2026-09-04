import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import i18n from '../../i18n';
import { installLocalStorage } from '../../test/localStorage';
import { backupFileName } from '../../lib/backup';
import { queryClient } from '../../lib/queryClient';
import { resetAchievements } from '../../lib/achievements';
import { achievementsFixture } from '../../test/achievements';
import { AchievementToasts } from '../../components/progress/AchievementToasts';
import { Progression } from '../Progression';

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

/** Flipped by the one suite that signs in as the demonstration visitor. */
let demo = false;

vi.mock('../../auth/AuthProvider', () => ({
  useAuth: () => ({ user: { username: 'ada', email: 'ada@exemple.fr', isDemo: demo }, refresh }),
}));

const { ProfileCard, DataCard, FinancialWipeCard, DangerZoneCard } = await import('./AccountTab');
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
  demo = false;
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

  /** Le bouton radio d'une option, qui est aussi le controle et pas seulement un mot. */
  const optionOf = (title: string) =>
    screen.getByRole('radio', { name: title }) as HTMLInputElement;

  /**
   * La case entiere: le cadre qui porte la bordure, la description et, du cote scelle,
   * le champ de phrase de passe. `data-shape` plutot qu'un role: depuis que la case est
   * un radio dans une etiquette, il n'y a plus de groupe nomme a interroger, et le
   * cadre n'est pas l'element que le lecteur d'ecran atteint.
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
    await act(async () => {
      await i18n.changeLanguage('fr');
    });
  });

  /**
   * The claim this card must never make.
   *
   * A wallet address is not a stored secret. `AccountsService.create` writes it in the
   * clear on `Account.connectorMeta` (accounts.service.ts:118), secret-crypto.service.ts
   * says so above the list of what it does encrypt, and `export()` copies the column
   * into `accounts` (data-io.service.ts:516) for both shapes of file. So the plain file
   * holds it, and a card saying the opposite — "does not contain: your wallet addresses"
   * — has somebody mail the file to themselves, where an address ties them to a public
   * balance that no passphrase taken later can take back.
   *
   * The passphrase buys the `secrets` block and nothing else, which today is the
   * `Credential` table: moralis, coingecko, openfigi.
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
    await act(async () => {
      await i18n.changeLanguage('fr');
    });
  });

  it('gives the sealed box the reason a passphrase is worth buying', () => {
    // Restoring elsewhere is what the envelope buys, because the secrets travel
    // decrypted inside it and stop depending on this instance's key. The old
    // paragraph never said it, and it is the only argument that answers "why bother".
    card();
    expect(boxOf('backup-sealed').textContent).toContain(i18n.t('settings:data.sealedHas3'));
  });

  /** Les puces d'une case, dans l'ordre ou elles sont dessinees. */
  const signsOf = (shape: 'backup-plain' | 'backup-sealed') => [
    ...boxOf(shape).querySelectorAll('li > span[aria-hidden]'),
  ];

  /**
   * Ce que la couleur des signes dit, et ce qu'elle n'a pas le droit de dire.
   *
   * Le + et le - disent present et absent. La case retenue les colorie desormais en
   * --positive et --negative, et l'argument qui l'avait refuse tient toujours pour
   * autre chose: lu comme un verdict, ce mapping mentirait dans les deux sens a la
   * fois, puisque le premier + du fichier clair est ses adresses de portefeuille, la
   * pire chose de la carte, et que le - du fichier scelle est une phrase de passe que
   * personne ne peut retrouver. La couleur ne porte donc que la polarite de contenance,
   * et le mot au-dessus de chaque liste est ce qui la nomme.
   *
   * Ce que ce test garde, c'est la consequence: le glyphe reste ecrit dans chaque puce
   * et chaque liste reste identifiable la couleur retiree. Le signe n'a jamais ete a la
   * couleur de le porter.
   */
  it('marks present and absent by a glyph, with the colour on top and never instead', () => {
    card();

    // La case retenue au chargement est la case claire, donc c'est elle qui est coloriee.
    const plain = signsOf('backup-plain');
    expect(plain.map((s) => s.textContent)).toEqual(['+', '+', '+', '+', '+', '-', '-']);
    for (const s of plain) {
      expect(s.className, s.textContent ?? '').toMatch(
        s.textContent === '+' ? /\bbg-positive\b/ : /\bbg-negative\b/,
      );
    }
    // Un signe ne prend jamais le jeton de l'autre.
    expect(plain.filter((s) => /\bbg-negative\b/.test(s.className)).length).toBe(2);

    // La case ecartee garde la puce grise qu'elle avait: rien n'est grise, rien n'est
    // colorie, et aucun de ses elements ne reclame l'un des deux jetons.
    const sealed = signsOf('backup-sealed');
    expect(sealed.map((s) => s.textContent)).toEqual(['+', '+', '+', '-']);
    for (const s of sealed) {
      expect(s.className, s.textContent ?? '').toMatch(/\bbg-surface-2\b/);
    }
    for (const el of boxOf('backup-sealed').querySelectorAll('*')) {
      expect(el.className, el.textContent ?? '').not.toMatch(/positive|negative/);
    }
    expect(boxOf('backup-sealed').className).not.toMatch(/opacity|text-ink-faint/);

    // Et les puces gardent la meme forme des deux cotes: seuls le fond et l'encre du
    // glyphe changent, donc la couleur retiree ne laisse pas deux dessins differents.
    const forme = (el: Element) =>
      el.className
        .split(/\s+/)
        .filter((c) => !/^(bg|text)-/.test(c))
        .join(' ');
    expect(new Set([...plain, ...sealed].map(forme)).size).toBe(1);
  });

  /** La couleur suit la case retenue, et pas la case claire. */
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

  /** Choisit la case scellee, qui est le controle et non plus sa description. */
  async function turnEncryptionOn() {
    await act(async () => {
      optionOf(i18n.t('settings:data.sealedTitle')).click();
    });
  }

  const passphraseField = () =>
    screen.queryByLabelText(i18n.t('settings:data.passphraseLabel')) as HTMLInputElement | null;

  /**
   * Le piege, et la raison d'etre de tout ce changement.
   *
   * Le champ etait toujours affiche et le laisser vide produisait un fichier en clair:
   * le mode n'etait jamais choisi, il etait deduit d'une inaction. Depuis que le lecteur
   * choisit, c'est precisement la que le silence devient dangereux: quelqu'un qui prend
   * l'option scellee, ne tape rien par distraction et telecharge croirait tenir une
   * sauvegarde chiffree et n'aurait qu'un fichier nu portant son salaire, sa date de
   * naissance et tous ses comptes. L'export doit refuser, et dire quoi faire.
   */
  it("refuse d'exporter quand la case scellee est choisie et la phrase vide", async () => {
    post.mockResolvedValue({ scope: 'full' });
    card();
    await turnEncryptionOn();

    await act(async () => {
      screen.getByRole('button', { name: i18n.t('settings:data.export') }).click();
    });

    // Rien n'est parti, et rien n'est descendu sur le disque.
    expect(post).not.toHaveBeenCalled();
    expect(downloaded).not.toHaveBeenCalled();
    // Et le refus dit quoi faire, plutot que de constater.
    expect(screen.getByRole('alert').textContent).toBe(i18n.t('settings:data.passphraseRequired'));
  });

  it("emmene le lecteur dans le champ refuse, pour qu'il ait quelque chose a faire", async () => {
    post.mockResolvedValue({ scope: 'full' });
    card();
    await turnEncryptionOn();
    await act(async () => {
      screen.getByRole('button', { name: i18n.t('settings:data.export') }).click();
    });
    expect(document.activeElement).toBe(passphraseField());
    expect(passphraseField()!.getAttribute('aria-invalid')).toBe('true');
  });

  it('des blancs seuls ne valent pas une phrase de passe', async () => {
    post.mockResolvedValue({ scope: 'full' });
    card();
    await turnEncryptionOn();
    typeInto(passphraseField()!, '          ');
    await act(async () => {
      screen.getByRole('button', { name: i18n.t('settings:data.export') }).click();
    });
    expect(post).not.toHaveBeenCalled();
  });

  /**
   * Le choix par defaut, et il reste le fichier clair.
   *
   * Personne ne doit se retrouver devant une phrase de passe obligatoire sans l'avoir
   * demandee: la case claire est cochee au premier rendu, et le champ n'existe pas.
   */
  it('part sur le fichier clair, sans champ a remplir', () => {
    card();
    expect(optionOf(i18n.t('settings:data.plainTitle')).checked).toBe(true);
    expect(optionOf(i18n.t('settings:data.sealedTitle')).checked).toBe(false);
    expect(passphraseField()).toBeNull();
  });

  /**
   * Les deux cases sont un groupe de boutons radio, et pas deux zones cliquables.
   *
   * C'est de la structure que sortent les quatre choses qu'il faudrait sinon ecrire a
   * la main et qu'on perd une par une: un seul arret de tabulation pour la paire, les
   * fleches qui passent de l'une a l'autre, l'espace qui choisit, et le « 1 sur 2 »
   * annonce avec l'intitule et l'etat. Ce test tient la structure, puisque c'est elle
   * qui donne le reste; le parcours au clavier lui-meme a ete verifie dans Chromium,
   * ou jsdom n'implemente ni les fleches d'un groupe radio ni le focus visible.
   */
  it('est un groupe de boutons radio nomme, et non deux zones cliquables', () => {
    card();
    const groupe = screen.getByRole('radiogroup', { name: i18n.t('settings:data.shapeLegend') });
    const options = [
      optionOf(i18n.t('settings:data.plainTitle')),
      optionOf(i18n.t('settings:data.sealedTitle')),
    ];
    // Deux radios du meme groupe: c'est `name` qui fait les fleches et l'exclusion
    // mutuelle, et sans lui il n'y a que deux cases a cocher cote a cote.
    expect(new Set(options.map((o) => o.name)).size).toBe(1);
    for (const option of options) {
      expect(groupe.contains(option)).toBe(true);
      // Masque a l'oeil et jamais a l'arbre: `hidden` ou l'absence emporteraient le
      // clavier avec l'apparence.
      expect(option.className).toContain('sr-only');
      // Le detail de la case suit l'intitule en description, plutot que d'etre
      // annonce en entier avant « selectionne, 1 sur 2 ».
      expect(option.getAttribute('aria-describedby')).toMatch(/-lists .*-note$/);
    }
  });

  it('revele le champ dans la case scellee, et non sous les deux', async () => {
    card();
    await turnEncryptionOn();
    const champ = passphraseField();
    expect(champ).not.toBeNull();
    // Le champ appartient a l'option: le mettre dedans est ce qui rend le lien
    // evident sans qu'aucune fleche ne l'explique.
    expect(boxOf('backup-sealed').contains(champ)).toBe(true);
    expect(boxOf('backup-plain').contains(champ)).toBe(false);
  });

  /**
   * Ce que le champ ne doit surtout pas faire, et qu'il faisait du temps de
   * l'interrupteur.
   *
   * Reveler un champ loin de son controle sans y emmener le clavier etait une
   * demi-mesure, donc l'ancien code y deplacait le focus. Ici ce serait une faute:
   * dans un groupe radio les fleches passent d'une option a l'autre, et voler le focus
   * en arrivant sur la case scellee enfermerait le lecteur dans un champ texte d'ou
   * aucune fleche ne ramene vers la case claire. Le champ est desormais l'arret de
   * tabulation suivant, ce qui est exactement la raison de l'avoir mis la.
   */
  it('ne vole pas le focus, pour que les fleches continuent de fonctionner', async () => {
    card();
    const scellee = optionOf(i18n.t('settings:data.sealedTitle'));
    await act(async () => {
      scellee.focus();
      scellee.click();
    });
    expect(passphraseField()).not.toBeNull();
    expect(document.activeElement).toBe(scellee);
  });

  it('ne garde pas une phrase de passe que le lecteur a rangee', async () => {
    // Eteindre puis exporter doit donner un fichier clair, sans qu'une valeur restee
    // dans l'etat parte quand meme au serveur.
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

  it('met en avant celle des deux cases qui decrit le fichier a venir', async () => {
    card();
    const claire = () => boxOf('backup-plain');
    const scellee = () => boxOf('backup-sealed');

    // Le mot le dit, et pas seulement la couleur.
    expect(claire().textContent).toContain(i18n.t('settings:data.boxActive'));
    expect(scellee().textContent).not.toContain(i18n.t('settings:data.boxActive'));

    // Et la bordure distingue vraiment les deux. Posee sur l'element, parce que
    // index.css se termine par un `* { border-color: var(--line) }` hors couche qui bat
    // tout le layered: avec la classe `border-brand`, les deux cases sortaient de la
    // meme couleur dans Chromium et la mise en avant n'existait pas.
    expect(claire().style.borderColor).toBe('var(--brand)');
    expect(scellee().style.borderColor).toBe('');
    // Le second pixel, et c'est lui qui porte le choix la ou la teinte ne peut pas:
    // en high-contrast, --brand et --line sont le meme noir (1.03:1, mesure dans
    // backupChoiceContrast.test.ts), donc seule l'epaisseur reste. Un anneau plutot
    // qu'une bordure de 2px: changer d'avis ne doit pas decaler la mise en page.
    expect(claire().style.boxShadow).toBe('0 0 0 1px var(--brand)');
    expect(scellee().style.boxShadow).toBe('');

    await turnEncryptionOn();
    expect(scellee().style.borderColor).toBe('var(--brand)');
    expect(scellee().style.boxShadow).toBe('0 0 0 1px var(--brand)');
    expect(claire().style.borderColor).toBe('');
    expect(claire().style.boxShadow).toBe('');
    expect(scellee().textContent).toContain(i18n.t('settings:data.boxActive'));
    // L'autre reste lue et non grisee, la comparaison est le propos: son texte est
    // toujours la, et rien ne l'eteint.
    expect(claire().textContent).toContain(i18n.t('settings:data.plainHas2'));
    expect(claire().className).not.toMatch(/opacity|grayscale/);
  });

  /**
   * Le jumeau, cherche et non trouve.
   *
   * La restauration lit un fichier scelle et reclame la phrase de passe, donc on peut
   * craindre le meme flou qu'a l'export. Il n'y est pas, et pour une raison de forme:
   * a l'export, un champ vide etait une demande *legitime* de fichier clair, que le
   * serveur honorait avec un 200 et un telechargement, si bien que le silence produisait
   * un mauvais fichier. A la restauration, une phrase vide ne produit rien du tout: le
   * bouton ne part pas. Le pire cas y est un bouton inerte sans explication, ce qui est
   * une gene et non une sauvegarde qu'on croit chiffree. Ce test tient cette propriete,
   * puisque c'est elle qui rend le cas sans danger.
   */
  it('ne restaure jamais un fichier scelle avec une phrase de passe vide', async () => {
    card();
    const fichier = screen.getByLabelText(i18n.t('settings:data.import'), {
      selector: 'input[type=file]',
    }) as HTMLInputElement;
    await act(async () => {
      Object.defineProperty(fichier, 'files', {
        configurable: true,
        value: [new File([JSON.stringify({ badlenEncryptedBackup: 1 })], 'b.json')],
      });
      fichier.dispatchEvent(new Event('change', { bubbles: true }));
    });

    const ouvrir = screen.getByRole('button', { name: i18n.t('settings:data.openAndRestore') });
    expect((ouvrir as HTMLButtonElement).disabled).toBe(true);
    await act(async () => {
      ouvrir.click();
    });
    expect(post).not.toHaveBeenCalled();
  });

  it('carries the passphrase the reader typed, and never in the path', async () => {
    post.mockResolvedValue({ badlenEncryptedBackup: 1 });
    card();
    await turnEncryptionOn();
    typeInto(passphraseField()!, 'moules-frites-a-quai-1867');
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

/**
 * The name the file lands under, from all three buttons that write one.
 *
 * They take the same full-scope backup, so they must not disagree about its name: one
 * writing `badlen-export-…` where the others write `badlen-backup-…`, for bytes that are
 * identical, makes the name say which button was pressed. And a name that says nothing
 * about whether a passphrase sealed the file leaves out the one property whose loss has
 * no recourse.
 */
describe('le nom du fichier de sauvegarde', () => {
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

  it('ecrit badlen-export, horodate, quand le fichier est en clair', async () => {
    post.mockResolvedValue({ scope: 'full' });
    await exportFrom(dataCard);
    expect(nameWritten()).toMatch(/^badlen-export-\d{4}-\d{2}-\d{2}_\d{2}-\d{2}-\d{2}\.json$/);
  });

  it('ajoute chiffre quand une phrase de passe scelle le fichier', async () => {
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

  it('donne le meme nom aux trois boutons qui prennent la meme sauvegarde', async () => {
    post.mockResolvedValue({ scope: 'full' });
    get.mockImplementation((path: string) =>
      path.includes('deletion')
        ? Promise.resolve({ allowed: true, lastRealUser: false })
        : Promise.resolve({ scope: 'full' }),
    );

    await exportFrom(dataCard);
    const depuisLaCarte = nameWritten();
    cleanup();

    render(
      <QueryClientProvider client={new QueryClient()}>
        <FinancialWipeCard />
      </QueryClientProvider>,
    );
    await act(async () => {
      screen.getByRole('button', { name: i18n.t('settings:wipe.action') }).click();
    });
    await act(async () => {
      screen.getByRole('button', { name: i18n.t('settings:danger.backup') }).click();
    });
    const depuisLEffacement = nameWritten();
    cleanup();

    render(
      <MemoryRouter>
        <QueryClientProvider client={new QueryClient()}>
          <DangerZoneCard />
        </QueryClientProvider>
      </MemoryRouter>,
    );
    // The card asks the instance whether this account may go before it offers the
    // button at all, so the answer has to land first.
    const supprimer = await screen.findByRole('button', {
      name: i18n.t('settings:danger.delete'),
    });
    await waitFor(() => expect((supprimer as HTMLButtonElement).disabled).toBe(false));
    await act(async () => {
      supprimer.click();
    });
    await act(async () => {
      screen.getByRole('button', { name: i18n.t('settings:danger.backup') }).click();
    });
    const depuisLaZoneRouge = nameWritten();

    // Same scope, same bytes, same name: only the stamp may differ between them.
    const sansHorodatage = (n: string) =>
      n.replace(/\d{4}-\d{2}-\d{2}_\d{2}-\d{2}-\d{2}/, '<stamp>');
    expect(sansHorodatage(depuisLEffacement)).toBe(sansHorodatage(depuisLaCarte));
    expect(sansHorodatage(depuisLaZoneRouge)).toBe(sansHorodatage(depuisLaCarte));
    expect(depuisLaZoneRouge).not.toContain('badlen-backup');
  });

  /**
   * Both names go back in through the same button, which is why the marker is a
   * middle segment and `.json` stays last: the picker filters on the extension, and
   * the restore reads the file rather than its name.
   */
  it('reprend les deux noms par le meme selecteur de fichiers', async () => {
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
    expect(screen.getByText(i18n.t('settings:data.sealedFileChosen'))).toBeTruthy();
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
describe("l'annonce de la restauration porte le nombre de ce qui manque", () => {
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

  it('dit le succes simple, sans parler de zero element, quand rien ne manque', async () => {
    const annonce = await restoreWith([]);
    expect(annonce).toContain(i18n.t('settings:data.imported', {}));
    expect(annonce).not.toMatch(/0 élément/);
    expect(annonce).not.toContain('non restauré');
  });

  it('accorde au singulier quand un seul element manque', async () => {
    const annonce = await restoreWith([{ what: 'comptes', count: 1, reason: 'doublon' }]);
    expect(annonce).toContain(i18n.t('settings:data.importedSkipped', { count: 1 }));
    expect(annonce).toContain('1 élément');
    expect(annonce).toContain('n’a pas été restauré');
  });

  it('accorde au pluriel, et la liste reste lisible a cote', async () => {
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
describe('la démonstration exporte, et le jalon qui le nomme se coche', () => {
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
    demo = true;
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
    return line()?.querySelector(`[aria-label="${nudge}"]`) === null;
  }

  async function pressExport() {
    await act(async () => {
      screen.getByRole('button', { name: i18n.t('settings:data.export') }).click();
    });
  }

  it('coche le jalon dès que le fichier est produit, sans rien écrire', async () => {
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

  it('ne coche rien quand le fichier n’est pas produit', async () => {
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
 * Both accounts were silent, for two different reasons, which is why both are walked
 * here. The demonstration is sent an empty `unseen` by an API that has no row to put in
 * it and never will, so no gesture of the visit could raise a card. And on an ordinary
 * account the row is written by the export route itself, server-side, with nothing in
 * the browser asking for the answer again: every other reported criterion invalidates
 * from `signalAchievement` the moment the API accepts it, this one did not, and the
 * card arrived at the next read — a minute later, on another page, or never.
 */
describe('l’export annonce le succès qu’il vient de faire gagner', () => {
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

  it('félicite le visiteur de la démonstration, sans rien écrire', async () => {
    demo = true;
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
    // Told to the API all the same, which refuses it like every other write to the
    // shared account. What must not happen is the card coming back for it.
    expect(post).toHaveBeenCalledWith('/achievements/seen', { keys: ['data_exported'] });
  });

  it('félicite aussi un compte ordinaire, sans attendre la lecture suivante', async () => {
    demo = false;
    // The route records the criterion itself: before the export there is nothing to
    // celebrate, after it the next read lists it as unseen. Which is the whole point —
    // something has to ask for that next read.
    let exported = false;
    get.mockImplementation((path: string) => {
      if (path !== '/achievements') return Promise.resolve({});
      const data = achievementsFixture(exported ? ['data_exported'] : []);
      return Promise.resolve(exported ? { ...data, unseen: ['data_exported'] } : data);
    });
    post.mockImplementation((path: string) => {
      if (path !== '/data/export') return Promise.resolve({ ok: true });
      exported = true;
      return Promise.resolve({ schemaVersion: 4, scope: 'full' });
    });
    visit();
    await waitFor(() => expect(get).toHaveBeenCalledWith('/achievements'));
    expect(card()).toBe(null);

    await pressExport();

    await waitFor(() => expect(card()).toBeTruthy());
    expect(screen.getByText(i18n.t('progress:items.data_exported.label'))).toBeTruthy();
  });
});
