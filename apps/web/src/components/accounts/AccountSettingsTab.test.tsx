import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';

const get = vi.fn();
const patch = vi.fn();
const post = vi.fn();

vi.mock('../../lib/api', async () => {
  const actual = await vi.importActual<typeof import('../../lib/api')>('../../lib/api');
  return {
    ...actual,
    api: {
      get: (path: string) => get(path),
      post: (path: string, body?: unknown) => post(path, body),
      patch,
      del: vi.fn(),
    },
  };
});

const { AccountSettingsTab } = await import('./AccountSettingsTab');
const { AccountDetail } = await import('./AccountDetail');
const { formatDate } = await import('../../lib/prefs');
const { AddObjectCard } = await import('../add/AddObjectCard');
const { openingDateWord } = await import('@badlen/shared');
const i18n = (await import('../../i18n')).default;

/**
 * The day an envelope was opened, as the Réglages tab lets it be stated.
 *
 * This card writes to the account and the column it writes is the one the Fiscalité tab
 * computes a threshold from, so what is held here is what it refuses to send, and that it
 * says so. The refusal that matters most is the empty one: `DateField` answers `''` for
 * anything it cannot parse, the route reads `''` as "erase this column", and a press of
 * Enregistrer halfway through typing therefore wiped a date nobody meant to touch --
 * silently, since nothing read the answer either.
 *
 * Clearing on purpose is still reachable, by its own button, and that is asserted too: a
 * refusal that also removes the way out would make the first typo permanent.
 *
 * Two more things are held here, and they are the reason the card exists at all: it is
 * offered on the accounts -- not the types -- where the date is useful and no other screen
 * writes it; and a date typed on this tab is what makes the Fiscalité tab date the
 * threshold, which is asserted on the whole account screen rather than on the two cards
 * side by side.
 */
beforeAll(async () => {
  await i18n.changeLanguage('fr');
});

afterEach(() => {
  cleanup();
});

beforeEach(() => {
  get.mockReset();
  patch.mockReset();
  post.mockReset();
  patch.mockResolvedValue({});
  post.mockResolvedValue({});
  get.mockImplementation((path: string) => answer(path, []));
});

/**
 * What this tab's cards read, for a reader who holds nothing.
 *
 * `/real-estate` is in here because the loan card of this tab asks it for the three terms
 * it states; every account that is not a loan leaves it unasked.
 */
function answer(path: string, positions: Record<string, unknown>[]): Promise<unknown> {
  if (path === '/positions') return Promise.resolve({ positions });
  if (path === '/real-estate') {
    return Promise.resolve({
      properties: [],
      loans: [],
      totals: { propertyValue: 0, debt: 0, equity: 0 },
    });
  }
  if (path.endsWith('/contributions/estimate')) {
    return Promise.resolve({
      amountEur: '0.00',
      orders: 0,
      otherCurrencyOrders: 0,
      from: null,
      to: null,
    });
  }
  return Promise.resolve([]);
}

function account(over: Record<string, unknown>) {
  return {
    id: 'acc-1',
    name: 'Sérénix Horizon 2',
    type: 'av',
    institution: 'Sérénix',
    currency: 'EUR',
    iban: null,
    bic: null,
    assetClass: 'equities' as const,
    valueEur: '30000.00',
    gainAbs: null,
    gainPct: null,
    costBasis: null,
    archived: false,
    openedAt: null,
    realEstateKind: null,
    areaSqm: null,
    address: null,
    builtYear: null,
    priceAsOf: null,
    priceAsOfByKind: {},
    balanceAsOf: null,
    cashEur: null,
    contributionsEur: null,
    contributionsStatedAt: null,
    unpricedHoldings: 0,
    pricedHoldings: 0,
    foreignCurrency: [],
    ...over,
  };
}

function renderTab(over: Record<string, unknown> = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return Object.assign(
    render(
      <MemoryRouter>
        <QueryClientProvider client={client}>
          <AccountSettingsTab account={account(over) as never} />
        </QueryClientProvider>
      </MemoryRouter>,
    ),
    { client },
  );
}

/**
 * Le compte ouvert en entier, sur l'onglet demande: la carte Fiscalite et le champ qui la
 * date vivent sur deux onglets du meme ecran, et c'est ce lien-la qui est en jeu plus bas.
 */
function renderDetail(over: Record<string, unknown>, tab: 'settings' | 'fiscal') {
  const row = account(over) as never;
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <MemoryRouter>
      <QueryClientProvider client={client}>
        <AccountDetail
          group={{
            key: 'assurance-vie',
            label: 'Assurance-vie',
            accounts: [row],
            total: '30000.00',
          }}
          account={row}
          tab={tab}
        />
      </QueryClientProvider>
    </MemoryRouter>,
  );
}

/** Les lignes que /positions rend pour ce compte: la carte Fiscalite n'existe qu'au-dessus
    d'une plus-value latente positive. */
function heldLines(positions: Record<string, unknown>[]) {
  get.mockImplementation((path: string) => answer(path, positions));
}

/** Tout ce que l'ecran dit, espaces normalises. */
function said() {
  return (document.body.textContent ?? '').replace(/\s+/g, ' ');
}

/** react-query settles on a macrotask, which `act` alone never lets through. */
async function settle() {
  for (let i = 0; i < 3; i++) {
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
  }
}

/**
 * Le mot sous lequel ce type de compte date sa colonne, lu la ou le produit le decide et
 * non recopie ici: un test qui reecrirait « Date d'achat » passerait le jour ou la carte
 * se remettrait a nommer les mots elle-meme, ce qui est justement ce qu'il tient.
 */
function dateLabel(type = 'av') {
  return i18n.t(`accounts.settings.dates.${openingDateWord(type)}.label`, { ns: 'wealth' });
}

/** The card, by the heading it leads with: this tab draws five of them. */
function card(type = 'av') {
  return screen.getByRole('heading', { name: dateLabel(type) }).closest('.rounded-card')!;
}

const field = () => document.querySelector('#opened-acc-1') as HTMLInputElement | null;

/** Type into the date field the way a reader does: day, month, year, in that order. */
async function type(value: string) {
  await act(async () => {
    fireEvent.change(field()!, { target: { value } });
  });
}

async function save(type = 'av') {
  await act(async () => {
    fireEvent.click(within(card(type) as HTMLElement).getByRole('button', { name: 'Enregistrer' }));
  });
  await settle();
}

describe("la date d'ouverture d'une enveloppe", () => {
  /* 2019 sur un compte cree aujourd'hui, et c'est delibere: une date anterieure a la
     fiche est le cas courant et non une faute -- une assurance-vie ouverte en 2019 et
     saisie en 2026 est exactement le lecteur pour qui le seuil des huit ans existe. Seul
     le futur est refuse, plus bas. */
  it('envoie la date saisie sur la route du compte', async () => {
    renderTab();
    await settle();

    await type('12/07/2019');
    await save();

    expect(patch).toHaveBeenCalledWith('/accounts/acc-1', { openedAt: '2019-07-12' });
    expect(within(card() as HTMLElement).getByRole('status').textContent).toContain('enregistrée');
  });

  /**
   * Le defaut que ce fichier existe pour tenir.
   *
   * Un champ a moitie tape rend la meme chaine vide qu'un champ efface, et la route lit
   * la chaine vide comme « efface cette colonne ». Enregistrer a ce moment-la effacait
   * la date, sans un mot, et avec elle le seuil que la carte Fiscalite en tire.
   *
   * Ce que le champ AFFICHE alors n'est pas assere ici, et c'est delibere: `DateField`
   * reprend son texte de la valeur qu'il vient de rendre, donc une saisie devenue
   * impossible a lire le vide sous les doigts du lecteur. C'est le comportement de ce
   * composant partage, sur toutes ses pages, et il n'appartient pas a cette carte.
   */
  it('refuse une date vide au lieu de l effacer en silence', async () => {
    renderTab({ openedAt: '2019-07-12' });
    await settle();

    await type('12/07');
    await save();

    expect(patch).not.toHaveBeenCalled();
    const shown = within(card() as HTMLElement).getByRole('alert').textContent ?? '';
    expect(shown).toContain('date complète');
    // La reprise nommee, parce qu'elle est la: ce compte porte une date et son retrait ne
    // laisse aucun bien en plan, donc le bouton est dessine juste a cote.
    expect(shown).toContain('Retirer la date');
  });

  /* Et la meme phrase sans sa clause de reprise la ou le bouton n'est pas dessine: deux
     phrases visibles en meme temps dans la meme carte, l'une envoyant vers un bouton que
     l'autre declare impossible, est ce qui fait douter le lecteur de tout l'ecran. Ici
     c'est un compte qui ne porte aucune date: il n'y a rien a retirer. */
  it('ne renvoie pas vers un bouton que la carte ne dessine pas', async () => {
    renderTab({ type: 'loan', openedAt: null });
    await settle();

    await type('01/03');
    await save('loan');

    expect(patch).not.toHaveBeenCalled();
    const shown = within(card('loan') as HTMLElement).getByRole('alert').textContent ?? '';
    expect(shown).toContain('date complète');
    expect(shown).not.toContain('Retirer la date');
  });

  it('refuse un jour qui n existe pas au calendrier', async () => {
    renderTab();
    await settle();

    // 2026 n'est pas bissextile: `new Date` roulerait ce jour au 1er mars.
    await type('29/02/2026');
    await save();

    expect(patch).not.toHaveBeenCalled();
    expect(within(card() as HTMLElement).getByRole('alert').textContent).toContain("n'existe pas");
  });

  it('refuse une date a venir, dont aucune maturite ne peut se compter', async () => {
    renderTab();
    await settle();

    const next = new Date();
    next.setFullYear(next.getFullYear() + 1);
    await type(`01/01/${next.getFullYear() + 1}`);
    await save();

    expect(patch).not.toHaveBeenCalled();
    expect(within(card() as HTMLElement).getByRole('alert').textContent).toContain('futur');
  });

  /**
   * Le futur n'est pas une faute partout: c'est la meme table que le mot qui le dit.
   *
   * Rien n'est ouvert demain ni achete demain, donc une enveloppe, un objet et une SCPI
   * le refusent. La premiere echeance d'un pret signe aujourd'hui tombe le mois prochain:
   * c'est le cas ordinaire, l'API le calcule juste, et le dialogue immobilier l'acceptait
   * deja -- la carte le refusait, donc les deux portes disaient deux choses de la meme
   * colonne.
   */
  it('accepte une premiere echeance a venir et refuse ailleurs un jour a venir', async () => {
    const ahead = new Date(Date.now() + 30 * 86_400_000);
    const dd = String(ahead.getDate()).padStart(2, '0');
    const mm = String(ahead.getMonth() + 1).padStart(2, '0');
    const typed = `${dd}/${mm}/${ahead.getFullYear()}`;
    /* Le jour attendu se lit sur les memes composantes locales que celles tapees, et non
       par `toISOString`, qui rend le jour UTC: a Paris entre minuit et deux heures les
       deux ne sont pas le meme jour, et ce test echouait pendant ces deux heures-la sur
       un composant qui n'avait rien fait de mal. */
    const expected = `${ahead.getFullYear()}-${mm}-${dd}`;

    renderTab({ type: 'loan' });
    await settle();
    await type(typed);
    await save('loan');
    expect(patch).toHaveBeenCalledWith('/accounts/acc-1', { openedAt: expected });
    cleanup();

    for (const over of [
      { type: 'av' },
      { type: 'object' },
      { type: 'real_estate', realEstateKind: 'scpi' },
    ]) {
      patch.mockClear();
      renderTab(over);
      await settle();
      await type(typed);
      await save(over.type);
      expect(patch, JSON.stringify(over)).not.toHaveBeenCalled();
      expect(
        within(card(over.type) as HTMLElement).getByRole('alert').textContent,
        JSON.stringify(over),
      ).toContain('futur');
      cleanup();
    }
  });

  /* Refuser le vide sans laisser d autre porte rendrait la premiere faute de frappe
     definitive. Le geste existe, il est nomme, et il n est offert que quand il y a
     quelque chose a reprendre. */
  it('retire la date par un geste qui le dit, et seulement s il y en a une', async () => {
    const { unmount } = renderTab();
    await settle();
    expect(
      within(card() as HTMLElement).queryByRole('button', { name: 'Retirer la date' }),
    ).toBeNull();
    unmount();

    renderTab({ openedAt: '2019-07-12' });
    await settle();
    await act(async () => {
      fireEvent.click(
        within(card() as HTMLElement).getByRole('button', { name: 'Retirer la date' }),
      );
    });
    await settle();

    expect(patch).toHaveBeenCalledWith('/accounts/acc-1', { openedAt: '' });
    expect(within(card() as HTMLElement).getByRole('status').textContent).toContain('retirée');
  });

  /**
   * Le champ ne peut pas montrer une date sous un message qui annonce son retrait.
   *
   * `DateField` garde ce que le lecteur est en train de taper, ce qui est voulu: un
   * Retour arriere dans « 15/01/2015 » laisse « 15/01/201 » a l'ecran pendant que le jour
   * tombe a rien. Mais le bouton « Retirer la date » reste dessine pendant ce temps -- il
   * se lit sur ce qui est enregistre, pas sur ce qui est tape -- et le retrait accepte ne
   * changeait plus rien a la boite: elle continuait d'afficher les caracteres a moitie
   * effaces sous « Date d'ouverture retirée. » La carte disait une chose et en montrait
   * une autre.
   */
  it('vide le champ quand le retrait est accepte, meme apres un effacement commence', async () => {
    renderTab({ openedAt: '2015-01-15' });
    await settle();
    // La notation est celle que le lecteur a choisie, ici celle par defaut.
    expect(field()!.value).toBe('15 janv. 2015');

    await type('15/01/201');
    expect(field()!.value).toBe('15/01/201');

    await act(async () => {
      fireEvent.click(
        within(card() as HTMLElement).getByRole('button', { name: 'Retirer la date' }),
      );
    });
    await settle();

    expect(patch).toHaveBeenCalledWith('/accounts/acc-1', { openedAt: '' });
    expect(within(card() as HTMLElement).getByRole('status').textContent).toContain('retirée');
    expect(field()!.value).toBe('');
  });

  /* Un compte archive se lit et ne s ecrit plus, ce que la carte du plafond juste
     au-dessus applique deja. La date reste lisible: la lire n est pas l ecrire. */
  it('n offre pas le champ sur un compte archive, mais montre ce qu il porte', async () => {
    renderTab({ archived: true, openedAt: '2019-07-12' });
    await settle();

    expect(field()).toBeNull();
    const shown = card() as HTMLElement;
    expect(within(shown).queryByRole('button', { name: 'Enregistrer' })).toBeNull();
    expect(within(shown).queryByRole('button', { name: 'Retirer la date' })).toBeNull();
    expect(shown.textContent).toContain('2019');
  });

  /**
   * La note de bas d onglet ne promet pas une carte que le compte ne porte pas.
   *
   * Elle enumerait ce que l onglet rassemble -- « la fiche, le plafond de versements, les
   * taux d imposition, les frais... » -- et trois de ces cartes ont une garde: un livret
   * n en porte aucune des trois, et lisait donc une liste de six cartes sous les trois
   * qu il a. Elle dit maintenant la regle, et sans nommer un seul type: une phrase qui
   * prend un type pour exemple redevient fausse a la carte suivante qui gagne ou perd sa
   * garde, ce qui est deja arrive une fois sur cette branche.
   */
  it('ne promet pas sur un livret les cartes qu un livret ne porte pas', async () => {
    renderTab({ type: 'savings', name: 'Livret A' });
    await settle();

    const note = [...document.querySelectorAll('p')]
      .map((n) => n.textContent ?? '')
      .find((t) => t.startsWith('Tout ce qui se règle'))!;
    expect(note).toBeTruthy();
    // Les cartes absentes ne sont nommees que comme absentes, jamais promises.
    expect(note).not.toMatch(/est ici[^.]*plafond/);
    expect(note).not.toMatch(/est ici[^.]*taux d'imposition/);
    expect(note).not.toMatch(/est ici[^.]*date d'ouverture/);
    // Et elle ne prend aucun type pour exemple, donc rien a y rajouter demain.
    expect(note).not.toMatch(/livret|PEA|assurance-vie|emprunt/i);
    // Et elles sont bien absentes de l'onglet.
    expect(screen.queryByRole('heading', { name: 'Plafond de versements' })).toBeNull();
    expect(screen.queryByRole('heading', { name: "Taux d'imposition" })).toBeNull();
    expect(screen.queryByRole('heading', { name: dateLabel('savings') })).toBeNull();
  });

  /**
   * La carte est offerte la ou cette date sert et ou aucun autre ecran ne l'ecrit.
   *
   * Deux raisons et non une. Sur un PEA et une assurance-vie, la date compte un seuil
   * fiscal. Sur un emprunt et un objet, elle est la seule trace de l'acquisition: un
   * emprunt ajoute depuis Ajouter > Emprunt n'est lie a aucun bien, donc le dialogue
   * immobilier ne l'atteint jamais et la page Immobilier le rend en lecture seule; la
   * date d'achat d'un objet n'est ecrite qu'a sa creation, et il n'existe aucun dialogue
   * d'edition d'objet. Sans cette carte, une date tapee de travers y serait definitive.
   *
   * La question se pose du COMPTE et non de son type, et c'est un immobilier qui le
   * montre: « sauf si un autre ecran l'ecrit » se tranche sur ce que cet autre ecran fait
   * vraiment de ce compte-la. Les murs ont leur porte dans le dialogue immobilier, donc
   * pas cette carte. Une SCPI n'en a aucune: /immobilier ne donne son bouton d'edition
   * qu'aux biens `p.kind !== 'scpi'`, et le papier a quitte cette page pour la categorie
   * `papier` de /patrimoine. Un type suffisait a se tromper; le compte, non.
   *
   * Les cas sont nommes un par un et ecrivent leur attendu. Un balayage compare aux
   * regles ne tomberait pas: la carte lit le predicat que l'assertion lirait, donc il se
   * donnerait raison a lui-meme sur un type dont la regle serait devenue fausse.
   */
  it('offre la carte la ou la date sert et n est ecrite nulle part ailleurs', async () => {
    const offeredOn = async (over: Record<string, unknown>) => {
      const { unmount } = renderTab(over);
      await settle();
      const offered =
        screen.queryByRole('heading', { name: dateLabel(over.type as string) }) !== null;
      unmount();
      return offered;
    };

    // Les cas qui font la regle, nommes.
    for (const over of [
      { type: 'pea' },
      { type: 'av' },
      { type: 'loan' },
      { type: 'object' },
      { type: 'real_estate', realEstateKind: 'scpi' },
    ]) {
      expect(await offeredOn(over), JSON.stringify(over)).toBe(true);
    }
    // Les murs gardent la porte du dialogue immobilier, `null` compris.
    expect(await offeredOn({ type: 'real_estate', realEstateKind: 'appartement' })).toBe(false);
    expect(await offeredOn({ type: 'real_estate', realEstateKind: null })).toBe(false);
    expect(await offeredOn({ type: 'savings' })).toBe(false);
    expect(await offeredOn({ type: 'checking' })).toBe(false);
  });

  /**
   * Le retrait est offert sur tout compte qui porte une date, pret immobilier compris.
   *
   * Il etait retire sur un pret qui finance un bien et doit encore, parce que la route le
   * refusait a tous les coups: vider le jour vidait l'echeancier, et le bien s'affichait
   * alors comme si sa dette etait remboursee. Ce n'etait pas l'ecriture qui etait fautive,
   * c'etait la lecture -- ce qu'un pret doit est desormais le solde que son lecteur a
   * enonce (`RealEstateService`), quel que soit son echeancier. Il ne reste donc aucun
   * chiffre a proteger, et ni le refus ni la phrase qui expliquait l'absence du bouton
   * n'ont plus de raison d'etre.
   */
  it('offre le retrait sur un pret immobilier comme sur tout le reste', async () => {
    renderTab({ type: 'loan', openedAt: '2015-01-15' });
    await settle();
    const shown = card('loan') as HTMLElement;
    expect(within(shown).getByRole('button', { name: 'Retirer la date' })).toBeTruthy();
    expect(within(shown).getByRole('button', { name: 'Enregistrer' })).toBeTruthy();
    // Et plus aucune phrase n'explique une absence qui n'existe plus.
    expect(shown.textContent).not.toContain('échéancier');
  });

  /**
   * La carte appelle cette date du mot que l'ecran de creation emploie deja.
   *
   * Le lecteur qui ajoute un lingot tape sa date sous « Date d'achat ». S'il s'est
   * trompe d'un mois, l'onglet Reglages est le seul endroit qui la corrige -- il n'existe
   * aucun dialogue d'edition d'objet -- et il l'y trouvait sous « Date d'ouverture », un
   * mot que son lingot n'a pas. Rien ne lui disait que c'etait le meme champ, donc la
   * date etait joignable sans etre corrigeable.
   *
   * Ce que ce test tient, c'est qu'un seul endroit decide du mot: les deux ecrans sont
   * montes pour de vrai et leurs mots compares l'un a l'autre, sans qu'aucune des deux
   * chaines soit reecrite ici. Recopier une table de mots dans la carte les ferait
   * diverger et ce test tomberait -- c'est exactement la condition sous test.
   */
  it('nomme la date comme l ecran qui l a fait saisir, et jusque dans ses phrases', async () => {
    // Ce que l'ecran de creation affiche pour un objet.
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <MemoryRouter>
        <QueryClientProvider client={client}>
          <AddObjectCard onDone={() => {}} />
        </QueryClientProvider>
      </MemoryRouter>,
    );
    await settle();
    const atCreation = (document.querySelector('label[for="o-date"]')?.textContent ?? '').trim();
    expect(atCreation).toBeTruthy();
    cleanup();

    // Ce que la carte de correction affiche pour le meme type de compte.
    renderTab({ type: 'object', name: 'Louis d or 20F' });
    await settle();
    const shown = card('object') as HTMLElement;
    const heading = within(shown).getByRole('heading').textContent ?? '';
    expect(atCreation).toContain(heading);
    expect(within(shown).getByLabelText(heading)).toBe(field());

    // Et le mot suit jusque dans les phrases: un titre « Date d'achat » au-dessus d'une
    // confirmation « Date d'ouverture enregistree » serait le meme defaut une ligne plus bas.
    expect(shown.textContent).not.toContain("Date d'ouverture");
    await type('12/04/2021');
    await save('object');
    const confirmed = within(card('object') as HTMLElement).getByRole('status').textContent ?? '';
    expect(confirmed).toContain(heading);
    expect(confirmed).not.toContain("Date d'ouverture");
  });

  /**
   * Les phrases de la carte sont vraies du compte qui la porte.
   *
   * Elles etaient fiscales et rien d'autre: le sous-titre promettait une maturite
   * fiscale, le retrait annoncait que la carte Fiscalite ne pourrait plus dater le seuil.
   * Sur un emprunt et sur un objet, qui n'ont pas de seuil, les deux etaient fausses. La
   * clause fiscale n'est donc servie que la ou `taxMaturityYears` repond, et ce qui reste
   * est la phrase vraie des quatre.
   */
  it('ne promet une maturite fiscale que la ou il y en a une', async () => {
    renderTab({ type: 'av' });
    await settle();
    expect(card()!.textContent).toContain('maturité fiscale');
    cleanup();

    for (const type of ['loan', 'object']) {
      renderTab({ type });
      await settle();
      const shown = card(type) as HTMLElement;
      expect(shown, type).toBeTruthy();
      expect(shown.textContent, type).not.toContain('fiscale');
      expect(shown.textContent, type).not.toContain('seuil');
      cleanup();
    }
  });

  /* Le retrait de la date le dit de la meme facon: la consequence fiscale n'est annoncee
     qu au compte qui en a une. */
  it('n annonce la consequence fiscale du retrait que sur une enveloppe a seuil', async () => {
    renderTab({ type: 'av', openedAt: '2019-07-12' });
    await settle();
    fireEvent.click(within(card() as HTMLElement).getByRole('button', { name: 'Retirer la date' }));
    await settle();
    expect(within(card() as HTMLElement).getByRole('status').textContent).toContain(
      "seuil de durée de ce compte n'est plus daté",
    );
    cleanup();

    renderTab({ type: 'object', openedAt: '2019-07-12' });
    await settle();
    fireEvent.click(
      within(card('object') as HTMLElement).getByRole('button', { name: 'Retirer la date' }),
    );
    await settle();
    const message = within(card('object') as HTMLElement).getByRole('status').textContent ?? '';
    expect(message).toContain('retirée.');
    expect(message).not.toContain('seuil');
  });

  /**
   * La seule raison d'etre de ce champ, et donc la seule preuve qui vaille.
   *
   * Taper une date et verifier qu'elle part sur la route ne prouve rien: ce qui est en
   * jeu, c'est que la carte Fiscalite du meme compte cesse de dire qu'elle ne connait pas
   * la date d'ouverture et date le seuil des huit ans. Les deux vivent sur deux onglets
   * d'un seul ecran, `AccountDetail`, qui passe `account.openedAt` a la carte: c'est cet
   * ecran-la qui est monte ici, et non les deux composants cousus a la main.
   *
   * Le second rendu recoit la chaine que la carte vient d'envoyer, telle quelle -- la
   * route la rend dans la ligne du compte, que la requete `accounts` invalidee par cette
   * meme carte va rechercher. La chaine n'est pas reecrite par le test: c'est celle-la, ou
   * rien.
   */
  it('date le seuil de la carte Fiscalite avec la date qui vient d etre saisie', async () => {
    // Une assurance-vie ouverte il y a trois ans: son seuil de huit ans est devant, quel
    // que soit le jour ou ce test tourne.
    const opened = new Date();
    opened.setFullYear(opened.getFullYear() - 3);
    const dd = String(opened.getDate()).padStart(2, '0');
    const mm = String(opened.getMonth() + 1).padStart(2, '0');
    const year = opened.getFullYear();
    heldLines([{ id: 'h1', accountId: 'acc-1', gainAbs: 10000 }]);

    // Avant la saisie: la carte ne peut pas dater le seuil, et c'est ce qu'elle dit.
    const before = renderDetail({ type: 'av', openedAt: null }, 'fiscal');
    await settle();
    expect(said()).toContain("ne connaît pas la date d'ouverture");
    before.unmount();

    const during = renderDetail({ type: 'av', openedAt: null }, 'settings');
    await settle();
    await type(`${dd}/${mm}/${year}`);
    await save();
    const sent = (patch.mock.calls[0]![1] as { openedAt: string }).openedAt;
    expect(sent).toBe(`${year}-${mm}-${dd}`);
    during.unmount();

    renderDetail({ type: 'av', openedAt: sent }, 'fiscal');
    await settle();
    expect(said()).toContain('seuil des 8 ans est atteint');
    // Huit ans apres le jour saisi, dans le format que le lecteur lit partout ailleurs.
    expect(said()).toContain(formatDate(`${year + 8}-${mm}-${dd}`));
  });

  /* Une ecriture qui echoue sans rien dire se lit comme une ecriture qui a marche: le
     champ montre ce qui a ete tape dans les deux cas. */
  it('dit ce que la route a refuse', async () => {
    const { ApiError } = await import('../../lib/api');
    patch.mockRejectedValue(new ApiError(400, 'La date est invalide.'));
    renderTab();
    await settle();

    await type('12/07/2019');
    await save();

    expect(within(card() as HTMLElement).getByRole('alert').textContent).toContain(
      'La date est invalide.',
    );
  });
});
