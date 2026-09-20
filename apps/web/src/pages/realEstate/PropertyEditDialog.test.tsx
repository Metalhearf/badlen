import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';

const get = vi.fn();
const post = vi.fn();
const patch = vi.fn();

vi.mock('../../lib/api', () => ({
  api: {
    get: (path: string) => get(path),
    post: (path: string, body?: unknown) => post(path, body),
    patch: (path: string, body?: unknown) => patch(path, body),
    del: vi.fn(),
  },
  ApiError: class extends Error {},
}));

const { PropertyEditDialog } = await import('./PropertyEditDialog');
const i18n = (await import('../../i18n')).default;

/**
 * Les deux dates de ce dialogue, refusees avant la premiere requete.
 *
 * Ce formulaire ecrit le pret puis le bien. Une annee mal tapee sur « Date d'acquisition »
 * -- 2027 pour 2026, le geste le plus courant qu'il y ait sur un champ de date -- se
 * faisait refuser par la route APRES que le pret ait ete enregistre et son solde recalcule:
 * une erreur au-dessus de deux ecritures qui, elles, avaient abouti. Et « 29/02/2026 »
 * passait partout, pour finir stocke au 1er mars, tout l'echeancier decale d'une echeance.
 *
 * Ce qui est assere ici est donc la CONDITION: rien n'est envoye. Les regles ne sont pas
 * celles de cet ecran -- elles viennent de `openingDateProblem`, la meme fonction que la
 * carte Reglages -- donc le lecteur rencontre la meme reponse par quelque porte qu'il
 * entre.
 *
 * La troisieme regle est celle que ce dialogue confondait: un champ vide demande de
 * retirer la date, un champ a demi tape est une date en cours de frappe. Les deux
 * arrivaient ici comme une date vide, donc la seconde effacait la colonne. Les trois
 * derniers cas tiennent la distinction dans les deux sens: le refus, et l'effacement
 * volontaire qui reste possible.
 */

function renderDialog(
  property: Parameters<typeof PropertyEditDialog>[0]['property'] = null,
  hooks: { onSaved?: () => void; onClose?: () => void } = {},
) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <PropertyEditDialog
        property={property}
        onClose={hooks.onClose ?? (() => {})}
        onSaved={hooks.onSaved ?? (() => {})}
        inline
      />
    </QueryClientProvider>,
  );
}

/** Un appartement deja enregistre, avec le pret qui le finance. */
function flat() {
  return {
    accountId: 'acc-flat',
    name: 'Appartement',
    institution: 'Banque du Toucan',
    openedAt: '2015-01-15',
    kind: 'appartement',
    areaSqm: 68,
    address: '3 rue des Lilas',
    builtYear: 1974,
    value: 300000,
    balanceAsOf: '2026-01-01',
    equity: 100000,
    ltv: null,
    details: null,
    loan: {
      accountId: 'acc-loan',
      name: 'Prêt immobilier',
      originalPrincipal: 200000,
      ratePct: 2.4,
      termMonths: 240,
      startDate: '2015-01-15',
      remainingBalance: 142350.5,
    },
  } as unknown as Parameters<typeof PropertyEditDialog>[0]['property'];
}

/** Un retour arriere, tel qu'un navigateur l'emet: un caractere de moins. */
async function backspace(id: string) {
  const box = document.querySelector(id) as HTMLInputElement;
  await act(async () => {
    fireEvent.change(box, { target: { value: box.value.slice(0, -1) } });
  });
}

async function typeInto(id: string, value: string) {
  await act(async () => {
    fireEvent.change(document.querySelector(id) as HTMLInputElement, { target: { value } });
  });
}

async function press(name: string) {
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name }));
    await new Promise((r) => setTimeout(r, 0));
  });
}

const save = () => press(i18n.t('realEstate:edit.save'));

const alert = () => screen.getByRole('alert').textContent ?? '';

beforeAll(async () => {
  await i18n.changeLanguage('fr');
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('les dates du dialogue immobilier', () => {
  it('n ecrit rien quand la date d acquisition est dans le futur', async () => {
    renderDialog();
    const nextYear = new Date();
    nextYear.setFullYear(nextYear.getFullYear() + 1);
    const typed = `01/06/${nextYear.getFullYear()}`;

    await typeInto('#pe-name', 'Appartement');
    await typeInto('#pe-opened', typed);
    await save();

    expect(post).not.toHaveBeenCalled();
    expect(patch).not.toHaveBeenCalled();
    expect(alert()).toContain("date d'acquisition");
  });

  /* La date de depart du pret, elle, peut etre a venir -- une premiere echeance le mois
     prochain est le cas ordinaire -- mais pas etre un jour qui n'existe pas. Le capital
     est saisi, donc un pret part vraiment et cette date en fait partie. */
  it('n ecrit rien quand le debut du pret n est pas un jour du calendrier', async () => {
    renderDialog();

    await typeInto('#pe-name', 'Appartement');
    await typeInto('#pe-principal', '200000');
    await typeInto('#pe-start', '29/02/2026');
    await save();

    expect(post).not.toHaveBeenCalled();
    // Deux champs de date dans ce dialogue: le refus dit lequel est en cause.
    expect(alert()).toContain('Début du prêt');
    expect(alert()).toContain("n'existe pas");
  });

  /**
   * Le meme jour impossible, mais sans capital: aucun pret ne part.
   *
   * Le bloc « Prêt » est toujours dessine en creation, et `saveProperty` le saute
   * entierement quand le capital est vide -- cette date n'aurait jamais ete envoyee.
   * Refuser dessus empechait d'enregistrer un bien pour une date que personne n'ecrit,
   * et un test montait justement le dialogue sans capital pour asserer ce refus: il
   * tenait le defaut en place a cote de son jumeau qui asserait l'inverse.
   */
  it('enregistre un bien sans pret meme si le debut du pret n est pas un jour du calendrier', async () => {
    post.mockResolvedValue({ id: 'acc-flat' });
    renderDialog();

    await typeInto('#pe-name', 'Appartement');
    await typeInto('#pe-value', '300000');
    await typeInto('#pe-start', '31/11/2025');
    await save();

    expect(post.mock.calls.filter((c) => c[0] === '/accounts')).toHaveLength(1);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('enregistre normalement une acquisition passee et une echeance a venir', async () => {
    post.mockResolvedValue({ id: 'acc-flat' });
    get.mockResolvedValue({ properties: [], loans: [], totals: {} });
    renderDialog();
    const next = new Date(Date.now() + 30 * 86_400_000);
    const start = `${String(next.getDate()).padStart(2, '0')}/${String(
      next.getMonth() + 1,
    ).padStart(2, '0')}/${next.getFullYear()}`;

    await typeInto('#pe-name', 'Appartement');
    await typeInto('#pe-opened', '15/01/2015');
    await typeInto('#pe-principal', '200000');
    await typeInto('#pe-term', '240');
    await typeInto('#pe-start', start);
    await save();

    expect(post.mock.calls.filter((c) => c[0] === '/accounts')).toHaveLength(2);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  /**
   * Une saisie incomplete n'est pas une demande d'effacement.
   *
   * `DateField` repond `''` pour tout ce qu'il ne sait pas lire, et ce dialogue envoie une
   * date vide telle quelle -- la route la lit comme un ordre d'effacer la colonne. Le
   * lecteur qui entrait dans « Début du prêt » pour verifier son jour, laissait « 15/01 »
   * et enregistrait effacait donc la date de depart du pret: tout l'echeancier de
   * /immobilier disparaissait, et l'ecran annoncait un enregistrement reussi. Les deux
   * gestes sont maintenant distingues, et c'est la phrase de la carte Reglages qui le dit.
   */
  it('refuse une saisie a demi tapee au lieu d effacer la date', async () => {
    renderDialog(flat());

    await typeInto('#pe-start', '15/01');
    await save();

    expect(patch).not.toHaveBeenCalled();
    expect(post).not.toHaveBeenCalled();
    // Et le refus nomme celui des deux champs qui est en cause.
    expect(alert()).toContain('Début du prêt');
    expect(alert()).toContain('date complète');
  });

  /* Le meme refus sur l'autre date du dialogue, que rien ne gardait. */
  it('refuse une acquisition a demi tapee au lieu d effacer la date', async () => {
    renderDialog(flat());

    await typeInto('#pe-opened', '15/01');
    await save();

    expect(patch).not.toHaveBeenCalled();
    expect(post).not.toHaveBeenCalled();
    expect(alert()).toContain("Date d'acquisition");
    expect(alert()).toContain('date complète');
  });

  /**
   * En creation, le bloc « Prêt » est toujours dessine et le lecteur peut y entrer sans
   * vouloir de pret. Le refus de la date de depart ne vaut donc que si un pret part
   * vraiment: `saveProperty` saute tout ce bloc quand le capital est vide, donc cette date
   * n'aurait jamais ete envoyee, et refuser dessus empechait d'enregistrer un bien.
   */
  it('enregistre un bien sans pret meme si le debut du pret est reste a demi tape', async () => {
    post.mockResolvedValue({ id: 'acc-flat' });
    renderDialog();

    await typeInto('#pe-name', 'Appartement');
    await typeInto('#pe-value', '300000');
    await typeInto('#pe-start', '15/01');
    await save();

    expect(post.mock.calls.filter((c) => c[0] === '/accounts')).toHaveLength(1);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  /**
   * Le vrai geste, et les deux moities de la regle sur le meme chemin.
   *
   * Un lecteur qui veut retirer la date d'acquisition appuie sur Retour arriere, pas sur
   * tout-selectionner-puis-supprimer. Au premier appui le jour ISO tombe a `''` et le
   * champ se vidait entierement a l'ecran: le lecteur lisait la boite vide qu'il voulait,
   * enregistrait, et se faisait refuser au-dessus d'un champ qui ne montrait rien -- sans
   * pouvoir en sortir, un Retour arriere dans une boite deja vide n'emettant aucun
   * evenement. Le champ garde donc ce qui est sous le curseur, et c'est seulement une fois
   * vide pour de bon que le vide redevient ce qu'il a toujours ete ici: la facon de retirer
   * une date, ce dialogue n'ayant pas de bouton pour cela.
   */
  it('refuse a mi-chemin puis efface une fois le champ vide, retour arriere apres retour arriere', async () => {
    get.mockResolvedValue({ properties: [], loans: [], totals: {} });
    renderDialog(flat());
    const box = () => document.querySelector('#pe-opened') as HTMLInputElement;
    // La notation est celle que le lecteur a choisie, ici celle par defaut.
    expect(box().value).toBe('15 janv. 2015');

    await backspace('#pe-opened');
    expect(box().value).toBe('15 janv. 201');
    await save();
    expect(patch).not.toHaveBeenCalled();
    expect(alert()).toContain("Date d'acquisition");

    while (box().value !== '') await backspace('#pe-opened');
    await save();

    expect(patch).toHaveBeenCalledWith(
      '/accounts/acc-flat',
      expect.objectContaining({ openedAt: '' }),
    );
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

/**
 * The state this dialog had no way of showing: the property is written and its loan's
 * first balance is not.
 *
 * Stating that balance is the last of six requests, and it used to be chained to the five
 * before it. A /real-estate that answered 502 therefore closed nothing, refreshed nothing
 * and printed "nothing was saved" over an account that existed -- from which the reader's
 * only move was to press Enregistrer again and own the property twice. What is asserted
 * here is that condition, never the happy path: the write is reported, the list behind
 * the dialog is refreshed, and pressing again writes no second property.
 */
describe('a property whose loan balance could not be stated', () => {
  function creating(onSaved = vi.fn(), onClose = vi.fn()) {
    const created = ['acc-flat', 'acc-loan'];
    post.mockImplementation((path: string) =>
      Promise.resolve(path === '/accounts' ? { id: created.shift() } : {}),
    );
    get.mockRejectedValue(new Error('502'));
    renderDialog(null, { onSaved, onClose });
    return { onSaved, onClose };
  }

  async function fillAndSave() {
    await typeInto('#pe-name', 'Appartement');
    await typeInto('#pe-value', '300000');
    await typeInto('#pe-opened', '15/01/2015');
    await typeInto('#pe-principal', '200000');
    await typeInto('#pe-term', '240');
    await typeInto('#pe-start', '15/01/2015');
    await save();
  }

  it('says both facts instead of announcing a failed save', async () => {
    creating();

    await fillAndSave();

    expect(post.mock.calls.filter((c) => c[0] === '/accounts')).toHaveLength(2);
    expect(alert()).toContain('enregistrés');
    expect(alert()).toContain('capital restant dû');
  });

  it('refreshes the screen behind it, and does not close over the message', async () => {
    const { onSaved, onClose } = creating();

    await fillAndSave();

    expect(onSaved).toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('replays the one step left instead of writing a second property', async () => {
    creating();
    await fillAndSave();

    await press(i18n.t('realEstate:edit.retry'));

    expect(post.mock.calls.filter((c) => c[0] === '/accounts')).toHaveLength(2);
    expect(get).toHaveBeenCalledTimes(2);
  });

  it('closes once the replayed step lands', async () => {
    const { onClose } = creating();
    await fillAndSave();
    get.mockResolvedValue({
      properties: [],
      loans: [{ accountId: 'acc-loan', schedule: { modelledBalance: 142350.5 } }],
      totals: {},
    });

    await press(i18n.t('realEstate:edit.retry'));

    expect(post.mock.calls.filter((c) => c[0] === '/accounts/acc-loan/balance')).toHaveLength(1);
    expect(onClose).toHaveBeenCalled();
  });
});
