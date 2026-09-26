import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { MemoryRouter } from 'react-router';

const { get, patch } = await import('../../test/doubles/api');

const { AccountSettingsTab } = await import('./AccountSettingsTab');
const { FiscalEstimate } = await import('./FiscalEstimate');
const i18n = (await import('../../i18n')).default;

/**
 * The rates the tax estimate applies, and the way to say they are not the reader's.
 *
 * What the card has to hold: it shows the shipped rates while nobody has stated anything
 * and says so, it writes nothing on an account whose value is a stated balance, a
 * correction goes out as a percentage on the three columns, and a return to the shipped
 * rates clears them rather than zeroing them -- zero being a real answer.
 *
 * The account in these cases carries a line in gain, and so a real estimate: a settings
 * card checked with nothing to settle would prove little.
 *
 * THE RULE OF THIS FILE, AND OF THE ESTIMATE CARD'S BESIDE IT:
 *
 * where a test covers a sentence shown conditionally, it has to render the state in which
 * that sentence would be FALSE if it were served. Checking that it appears where it is
 * true proves nothing: the condition is what is being tested, not the sentence.
 */
beforeAll(async () => {
  await i18n.changeLanguage('fr');
});

afterEach(() => {
  cleanup();
});

/** A line of the account, as GET /positions answers it, and in gain. */
const LINE = {
  id: 'h1',
  name: 'Mappemonde Actions',
  ticker: 'CW8',
  isin: 'ZZTESTETF018',
  kind: 'etf',
  accountId: 'acc-1',
  accountName: 'Assurance-vie Sérénix',
  accountType: 'av',
  accountOpenedAt: '2015-01-01',
  quantity: 100,
  quantityFromLots: false,
  costBasis: 15000,
  costBasisUnit: 150,
  price: 200,
  value: 20000,
  priceDate: '2026-08-14',
  worthlessAt: null,
  quoteCurrency: null,
  weight: 100,
  gainAbs: 5000,
  gainPct: 33.33,
  feesTotal: null,
  feesFromLots: false,
  spark: [19000, 20000],
  editable: {
    quantity: '100',
    costBasis: '15000.00',
    feesTotal: null,
    ter: null,
    worthlessAt: null,
  },
};

/** The lines the route answers for this account, in gain unless stated otherwise. */
function positions(lines: unknown[] = [LINE]) {
  get.mockImplementation((path: string) => {
    if (path === '/positions') {
      return Promise.resolve({
        summary: { unrealized: 5000, realized: null, total: null },
        positions: lines,
        pricing: { pricedHoldings: lines.length, unpricedHoldings: 0, asOf: null },
      });
    }
    return Promise.resolve([]);
  });
}

beforeEach(() => {
  get.mockReset();
  patch.mockReset();
  patch.mockResolvedValue({});
  positions();
});

function account(over: Record<string, unknown>) {
  return {
    id: 'acc-1',
    name: 'Assurance-vie Sérénix',
    type: 'av',
    institution: 'Sérénix',
    currency: 'EUR',
    iban: null,
    bic: null,
    assetClass: 'equities' as const,
    valueEur: '48000.00',
    gainAbs: null,
    gainPct: null,
    costBasis: null,
    archived: false,
    openedAt: '2015-01-01',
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
    taxSocialPct: null,
    taxIncomePct: null,
    taxMaturedIncomePct: null,
    unpricedHoldings: 0,
    pricedHoldings: 1,
    foreignCurrency: [],
    ...over,
  };
}

function renderTab(over: Record<string, unknown>) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <MemoryRouter>
      <QueryClientProvider client={client}>
        <AccountSettingsTab account={account(over) as never} />
      </QueryClientProvider>
    </MemoryRouter>,
  );
}

/** react-query settles on a macrotask, which `act` alone never lets through. */
async function settle() {
  for (let i = 0; i < 3; i++) {
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
  }
}

/** What the card says, printed or folded behind an information mark. */
function text(container: HTMLElement) {
  const marks = [...container.querySelectorAll('[aria-label]')]
    .map((el) => el.getAttribute('aria-label') ?? '')
    .join(' ');
  return `${plain(container)} ${marks}`.replace(/\s+/g, ' ');
}

function plain(container: HTMLElement) {
  return container.textContent?.replace(/\s+/g, ' ') ?? '';
}

/** The fields by their id, the way the other cards of this tab look for them. */
function field(id: string) {
  return document.querySelector(`#${id}`) as HTMLInputElement;
}

describe('the tax rates of an account', () => {
  it('shows the shipped rates while the reader corrects nothing', async () => {
    const { container } = renderTab({});
    await settle();

    const said = text(container);
    expect(said).toContain("Taux d'imposition");
    expect(said).toContain(
      "Badlen estime l'impôt latent de ce compte avec les taux en vigueur en 2026",
    );
    // Les trois taux d'une assurance-vie, dont celui d'après le cap des huit ans : 7,5 %
    // et non zéro, ce que la carte affirmait jusqu'au 6 septembre 2026. Le terme et sa
    // valeur sont deux éléments voisins d'une liste de définitions, donc `textContent` les
    // colle : c'est ce qui prouve que la valeur lue est bien celle de ce terme-là.
    expect(said).toContain('Prélèvements sociaux17,2 %');
    expect(said).toContain('Impôt sur le revenu avant 8 ans12,8 %');
    expect(said).toContain('Impôt sur le revenu après 8 ans7,5 %');
    // L'autre moitié de la règle : tant que rien n'est saisi, le paragraphe du bas a le
    // droit de nommer le cas courant, et il le nomme. Le cas d'à côté prouve qu'il se tait
    // dès que ce n'est plus vrai ; les deux ensemble prouvent la condition, là où l'un des
    // deux seul ne prouverait qu'une phrase.
    expect(said).toContain('Les taux ci-dessus sont donc ceux du cas courant');
  });

  /**
   * Sur une enveloppe qui a passé son seuil, le libellé nu serait faux : la carte énoncerait
   * deux taux d'impôt sur le revenu pour le même compte sans dire lequel s'applique.
   *
   * Le cas rendu est le plus net des deux, le PEA mûr — 12,8 % listés contre 0 % appliqués
   * à quelques centimètres au-dessus. Sur l'assurance-vie mûre du compte de référence,
   * c'est 12,8 % contre 7,5 %.
   */
  it('dates the pre-threshold rate on an account that has already passed it', async () => {
    const { container } = renderTab({
      type: 'pea',
      name: 'PEA Parquet Direct',
      openedAt: '2015-01-01',
    });
    await settle();

    const said = text(container);
    expect(said).toContain('Impôt sur le revenu avant 5 ans12,8 %');
    expect(said).toContain('Impôt sur le revenu après 5 ans0,0 %');
    // Le libellé nu, celui qui laissait le lecteur choisir entre les deux.
    expect(said).not.toContain('Impôt sur le revenu12,8 %');

    // Et le champ qui corrige ce taux porte le nom de la ligne qui l'annonce : deux noms
    // pour un taux seraient la même ambiguïté, un écran plus loin.
    fireEvent.click(
      [...container.querySelectorAll('button')].find(
        (b) => b.textContent === 'Régler les taux',
      ) as HTMLButtonElement,
    );
    expect(document.querySelector('label[for="account-tax-income"]')?.textContent).toBe(
      'Impôt sur le revenu avant 5 ans',
    );
  });

  it("says the rates shown are the reader's as soon as they have stated one", async () => {
    const { container } = renderTab({ taxMaturedIncomePct: '0' });
    await settle();

    const said = text(container);
    expect(said).toContain(
      "Badlen estime l'impôt latent de ce compte avec les taux que vous avez saisis",
    );
    expect(said).toContain('Impôt sur le revenu après 8 ans0,0 %');
    // Les deux qu'il n'a pas touchés restent ceux de la table.
    expect(said).toContain('Prélèvements sociaux17,2 %');
    // Et la carte cesse d'appeler « cas courant » des taux qu'elle vient d'attribuer au
    // lecteur : le paragraphe du bas affirmait le contraire de l'en-tête, deux lignes plus
    // bas, sur le chemin même que ce chantier ouvre. Ce qui reste de ce paragraphe est ce
    // qui est vrai dans les deux états.
    expect(said).not.toContain('cas courant');
    expect(said).toContain('Badlen ne connaît pas votre foyer fiscal');
  });

  /**
   * Les deux cartes sont sur deux onglets, et chacune renvoie à l'autre par son nom.
   *
   * Elles se lisaient l'une sous l'autre, et la phrase de l'estimation disait « plus bas ».
   * Ce que ce cas tient est ce qui remplace ce voisinage : l'estimation nomme l'onglet où
   * les taux se règlent, la carte des taux est bien sur cet onglet-là, et les chiffres que
   * la phrase promet sont dessinés.
   */
  it('names the tab it is set on, from the card it sets', async () => {
    const { container } = renderTab({});
    await settle();
    const settings = text(container);
    expect(settings).toContain("Taux d'imposition");
    // Et l'onglet des réglages ne dessine pas l'estimation: ce sont deux questions.
    expect(settings).not.toContain('Fiscalité (estimation)');

    const estimate = render(
      <MemoryRouter>
        <FiscalEstimate
          lines={[LINE] as never}
          type="av"
          openedAt="2015-01-01"
          rates={account({}) as never}
        />
      </MemoryRouter>,
    );
    const drawn = text(estimate.container);
    expect(drawn).toContain('Fiscalité (estimation)');
    // 5 000 EUR de plus-value, une assurance-vie mûre : 17,2 % + 7,5 % = 24,7 %.
    expect(drawn).toContain('1 235,00');
    // La phrase envoie sur l'onglet, pas vers le bas de celui-ci. (« plus bas » tout court
    // ne prouverait rien: la réserve sur l'abattement dit qu'un montant dû est plus bas.)
    expect(drawn).toContain("Ces taux se règlent sur l'onglet Réglages");
    expect(drawn).not.toContain('se règlent sur ce compte, plus bas');
  });

  /**
   * Un PEA fraîchement ouvert, ou un compte dont toutes les lignes sont en moins-value :
   * `FiscalEstimate` ne dessine rien, et la carte ne doit pas renvoyer à une estimation
   * absente. Elle reste en place — un taux qu'on ne pourrait régler qu'une fois en
   * plus-value serait un taux qu'on ne peut pas régler avant d'acheter.
   */
  it('announces no estimate when there is none, and is still settable', async () => {
    positions([{ ...LINE, costBasis: 30000, costBasisUnit: 300, gainAbs: -10000, gainPct: -33.3 }]);
    const { container } = renderTab({});
    await settle();

    const said = text(container);
    expect(said).not.toContain('Fiscalité (estimation)');
    expect(said).toContain("Taux d'imposition");
    expect(said).not.toContain('estimation ci-dessus');
    expect(said).toContain("Badlen estime l'impôt latent de ce compte avec les taux en vigueur");
    // Et le réglage reste atteignable : le bouton est là, et le champ s'ouvre.
    fireEvent.click(
      [...container.querySelectorAll('button')].find(
        (b) => b.textContent === 'Régler les taux',
      ) as HTMLButtonElement,
    );
    expect(field('account-tax-social').value).toBe('17.2');
  });

  /**
   * Ce que Badlen ne sait pas n'est pas le même d'une enveloppe à l'autre, et la carte se
   * dessine sur quatre.
   *
   * La date de chacun des versements — la réforme se joue au 27 septembre 2017 et sur le
   * jour de chaque prime, pas sur celui du contrat — le total versé sur tous les contrats
   * et l'abattement annuel sont des faits d'assurance-vie. Un compte-titres est au taux
   * forfaitaire, plat : lui annoncer que ces faits décident de son taux réel serait lui
   * opposer le barème d'une autre enveloppe. Ce qui reste vrai partout est le foyer fiscal,
   * qui décide bien entre forfait et barème progressif.
   */
  it('cites the unknowns of a life-insurance contract only on one', async () => {
    const life = renderTab({});
    await settle();

    const onAv = text(life.container);
    expect(onAv).toContain('Badlen ne connaît pas votre foyer fiscal');
    expect(onAv).toContain('Sur une assurance-vie');
    expect(onAv).toContain('vos dates de versement');
    expect(onAv).toContain('ce que vous avez versé ailleurs');
    cleanup();

    const flat = renderTab({ type: 'cto', name: 'Compte-titres', openedAt: null });
    await settle();

    const onCto = text(flat.container);
    expect(onCto).toContain("Taux d'imposition");
    expect(onCto).toContain('Badlen ne connaît pas votre foyer fiscal');
    expect(onCto).not.toContain('vos versements');
    expect(onCto).not.toContain('vos autres contrats');
    expect(onCto).not.toContain('abattement');
  });

  /**
   * L'abattement est un fait, et l'onglet ne doit le dire qu'une fois.
   *
   * Les deux cartes se dessinent dans la même colonne, et la réserve a vécu un temps sur
   * les deux à la fois, dans deux formulations déjà divergentes — quatre chaînes pour une
   * affirmation, dont la moitié aurait fini par qualifier l'estimation autrement que
   * l'autre. Elle reste sur la carte qui montre le montant qu'elle rend trop haut ; la
   * carte des taux, qui ne montre aucun montant, ne la reprend pas.
   *
   * Le compte de ce cas est une assurance-vie de 2015 aux taux du cas courant, donc l'état
   * où la réserve EST servie : c'est le seul où un retour de la phrase sur la seconde carte
   * ferait deux occurrences plutôt qu'une, et donc le seul où ce test peut échouer.
   */
  it('names the allowance on the amounts card alone, and only once', async () => {
    const { container } = renderTab({});
    await settle();
    // Rien sur l'onglet des réglages: la réserve porte sur un montant, et aucun montant
    // n'est écrit ici.
    expect(text(container)).not.toContain('abattement');

    const estimate = render(
      <MemoryRouter>
        <FiscalEstimate
          lines={[LINE] as never}
          type="av"
          openedAt="2015-01-01"
          rates={account({}) as never}
        />
      </MemoryRouter>,
    );
    const drawn = text(estimate.container);
    expect(drawn.match(/abattement/g)?.length).toBe(1);
    expect(drawn).toContain("Aucun abattement n'en est déduit");
  });

  it('draws nothing on an account whose value is a stated balance', async () => {
    const { container } = renderTab({ type: 'savings', name: 'Livret A', cashEur: null });
    await settle();

    expect(text(container)).not.toContain("Taux d'imposition");
  });

  /**
   * Corriger un taux ne doit pas en figer trois.
   *
   * C'est tout l'intérêt de trois colonnes plutôt qu'une : un lecteur qui corrige ses
   * prélèvements sociaux n'a rien dit de son impôt sur le revenu, et écrire dans sa ligne
   * le chiffre du jour sortirait ce compte de la table pour de bon — la loi de finances
   * suivante déplacerait `tax.ts` pendant que cette ligne continuerait de citer l'ancien
   * taux sous la phrase « les taux que vous avez saisis ».
   */
  it('sends only the rate the reader moved', async () => {
    const { container } = renderTab({});
    await settle();

    fireEvent.click(
      [...container.querySelectorAll('button')].find(
        (b) => b.textContent === 'Régler les taux',
      ) as HTMLButtonElement,
    );
    // Le champ s'ouvre sur ce qui s'applique, pas vide : le lecteur corrige un terme sur
    // trois et n'a pas à retrouver les deux autres.
    expect(field('account-tax-social').value).toBe('17.2');
    fireEvent.change(field('account-tax-social'), { target: { value: '15,5' } });
    fireEvent.submit(field('account-tax-social').closest('form') as HTMLFormElement);
    await settle();

    // La virgule d'un clavier français devient le point que la route accepte, et les deux
    // taux laissés tels quels restent absents, donc leurs colonnes restent nulles et
    // suivront la table le jour où elle bougera.
    expect(patch).toHaveBeenCalledWith('/accounts/acc-1', { taxSocialPct: '15.5' });
  });

  /**
   * A message nobody hears is a message that does not exist: the confirmation turns up
   * under a form a screen reader has no reason to look at again, so it is read out only
   * because `role="status"` tells the reader to. Asked of the rendered role rather than of
   * the source, which a change of one operator walked past.
   */
  it('announces the save politely rather than only painting it', async () => {
    const { container } = renderTab({});
    await settle();

    fireEvent.click(
      [...container.querySelectorAll('button')].find(
        (b) => b.textContent === 'Régler les taux',
      ) as HTMLButtonElement,
    );
    fireEvent.change(field('account-tax-social'), { target: { value: '15,5' } });
    fireEvent.submit(field('account-tax-social').closest('form') as HTMLFormElement);
    await settle();

    const said = container.querySelector('[role="status"]');
    expect(said, 'the saved message is drawn into silence').not.toBeNull();
    expect(said!.textContent).toBe('Taux enregistrés.');
  });

  /**
   * Et ouvrir le formulaire pour le refermer par Enregistrer ne fait rien, ni dans la base
   * ni dans ce que la carte annonce.
   *
   * Aucune requête : un PATCH vide toucherait `updatedAt` sans qu'une colonne change. Et
   * surtout, pas « Taux enregistrés. » — la carte annoncerait un enregistrement deux
   * centimètres au-dessus d'un paragraphe qui continue de dire « les taux en vigueur en
   * 2026 ». Le formulaire reste ouvert avec sa réponse dedans : un lecteur à qui on ne dit
   * rien se demande si c'est passé.
   */
  it('saves nothing and announces nothing when the reader moved nothing', async () => {
    const { container } = renderTab({});
    await settle();

    fireEvent.click(
      [...container.querySelectorAll('button')].find(
        (b) => b.textContent === 'Régler les taux',
      ) as HTMLButtonElement,
    );
    fireEvent.submit(field('account-tax-social').closest('form') as HTMLFormElement);
    await settle();

    expect(patch).not.toHaveBeenCalled();
    const said = text(container);
    expect(said).toContain("Aucun taux n'a changé");
    expect(said).not.toContain('Taux enregistrés');
    // Et la carte dit toujours ce qu'elle disait : le compte n'a pas basculé.
    expect(said).toContain('avec les taux en vigueur en 2026');
    expect(document.querySelector('#account-tax-social')).not.toBeNull();
  });

  /**
   * Retaper la valeur déjà appliquée est le même non-événement, et doit donner la même
   * réponse : c'est la comparaison qui décide, pas le fait d'avoir touché au clavier.
   */
  it('saves nothing when the reader retypes the value already applied', async () => {
    const { container } = renderTab({});
    await settle();

    fireEvent.click(
      [...container.querySelectorAll('button')].find(
        (b) => b.textContent === 'Régler les taux',
      ) as HTMLButtonElement,
    );
    fireEvent.change(field('account-tax-social'), { target: { value: '17,2' } });
    fireEvent.submit(field('account-tax-social').closest('form') as HTMLFormElement);
    await settle();

    expect(patch).not.toHaveBeenCalled();
    expect(text(container)).toContain("Aucun taux n'a changé");
  });

  /**
   * Un compte archivé se lit et ne s'écrit plus : le bouton n'y est pas, donc aucune phrase
   * de cette carte ne doit y proposer une correction. Ce qui reste — le taux appliqué et ce
   * que Badlen ne sait pas — est vrai d'un compte clos.
   */
  it('invites no correction on an archived account', async () => {
    const { container } = renderTab({ archived: true });
    await settle();

    const said = text(container);
    expect(said).toContain("Badlen estime l'impôt latent de ce compte avec les taux en vigueur");
    expect(said).toContain('Badlen ne connaît pas votre foyer fiscal');
    expect(said).not.toContain('corrigez-les ici');
    expect(said).not.toContain('vous laisse le corriger');
    expect(
      [...container.querySelectorAll('button')].find((b) => b.textContent === 'Régler les taux'),
    ).toBeUndefined();
  });

  it('refuses what is not a rate, without sending anything', async () => {
    const { container } = renderTab({});
    await settle();

    fireEvent.click(
      [...container.querySelectorAll('button')].find(
        (b) => b.textContent === 'Régler les taux',
      ) as HTMLButtonElement,
    );
    fireEvent.change(field('account-tax-social'), { target: { value: '120' } });
    fireEvent.submit(field('account-tax-social').closest('form') as HTMLFormElement);
    await settle();

    expect(patch).not.toHaveBeenCalled();
    expect(text(container)).toContain('entre 0 et 100, avec au plus une décimale');
  });

  /**
   * La carte promet de dire quels taux elle a appliqués. Un taux à deux décimales tiendrait
   * dans la colonne mais dans aucune des surfaces qui le citent : 17,25 s'afficherait
   * « 17,3 % » sous une estimation calculée à 30,05 %, et le chiffre montré cesserait
   * d'être le chiffre appliqué.
   */
  it('refuses a decimal the display could not render', async () => {
    const { container } = renderTab({});
    await settle();

    fireEvent.click(
      [...container.querySelectorAll('button')].find(
        (b) => b.textContent === 'Régler les taux',
      ) as HTMLButtonElement,
    );
    fireEvent.change(field('account-tax-social'), { target: { value: '17,25' } });
    fireEvent.submit(field('account-tax-social').closest('form') as HTMLFormElement);
    await settle();

    expect(patch).not.toHaveBeenCalled();
    expect(text(container)).toContain('au plus une décimale');
    // Et une seule décimale passe, sinon la borne aurait mangé le cas ordinaire.
    fireEvent.change(field('account-tax-social'), { target: { value: '17,2' } });
    fireEvent.submit(field('account-tax-social').closest('form') as HTMLFormElement);
    await settle();

    // 17,2 est ce qui s'applique déjà, donc rien ne part : la saisie est acceptée, et
    // aucune colonne ne quitte la table pour un chiffre qui ne la contredit pas.
    expect(patch).not.toHaveBeenCalled();
    expect(text(container)).toContain("Aucun taux n'a changé");
  });

  /**
   * Le formulaire ne doit pas s'ouvrir sur une valeur que son propre contrôle refuse.
   *
   * La borne à une décimale ne vit que dans cette carte : la route et la colonne en
   * acceptent quatre, et un export retouché à la main ou un appel direct peut donc y
   * déposer 17,25. Prérempli tel quel, le lecteur s'entendrait reprocher une décimale de
   * trop sur un chiffre que l'application a tapé pour lui, et ne pourrait plus rien
   * enregistrer sans le retaper.
   */
  it('opens the field on a value its own check accepts', async () => {
    const { container } = renderTab({ taxSocialPct: '17.25' });
    await settle();

    fireEvent.click(
      [...container.querySelectorAll('button')].find(
        (b) => b.textContent === 'Régler les taux',
      ) as HTMLButtonElement,
    );
    expect(field('account-tax-social').value).toBe('17.3');

    // Et l'enregistrement passe sans que le lecteur ait rien retapé.
    fireEvent.submit(field('account-tax-social').closest('form') as HTMLFormElement);
    await settle();

    expect(text(container)).not.toContain('au plus une décimale');
    // 17,3 n'est pas 17,25 : c'est bien une correction, et elle part seule.
    expect(patch).toHaveBeenCalledWith('/accounts/acc-1', { taxSocialPct: '17.3' });
  });

  /**
   * Une enveloppe sans seuil n'a pas d'« après », donc pas de champ pour un second taux
   * d'impôt : `tax.ts` pose que les deux figures y sont le même nombre. Un champ non
   * dessiné ne doit pas envoyer une valeur que le lecteur n'a ni vue ni choisie.
   */
  it('does not let an undrawn field send a diverging rate', async () => {
    const { container } = renderTab({ type: 'cto', name: 'Compte-titres', openedAt: null });
    await settle();

    // Ni la ligne du taux mûr dans la liste, ni son champ dans le formulaire. Et le taux
    // d'impôt garde son libellé nu : sans « après », il n'y a pas d'« avant » à dater.
    expect(text(container)).not.toContain('Impôt sur le revenu après');
    expect(text(container)).not.toContain('Impôt sur le revenu avant');
    expect(text(container)).toContain('Impôt sur le revenu12,8 %');
    fireEvent.click(
      [...container.querySelectorAll('button')].find(
        (b) => b.textContent === 'Régler les taux',
      ) as HTMLButtonElement,
    );
    expect(document.querySelector('#account-tax-matured-income')).toBeNull();

    fireEvent.change(field('account-tax-income'), { target: { value: '30' } });
    fireEvent.submit(field('account-tax-income').closest('form') as HTMLFormElement);
    await settle();

    // Le taux d'après le seuil suit celui d'aujourd'hui plutôt que de rester aux 12,8 %
    // sur lesquels le champ absent s'était ouvert. Les prélèvements sociaux, eux, n'ont pas
    // bougé, donc leur colonne reste nulle.
    expect(patch).toHaveBeenCalledWith('/accounts/acc-1', {
      taxIncomePct: '30',
      taxMaturedIncomePct: '30',
    });
  });

  it('clears the columns rather than zeroing them on a return to the shipped rates', async () => {
    const { container } = renderTab({ taxSocialPct: '15.5' });
    await settle();

    fireEvent.click(
      [...container.querySelectorAll('button')].find(
        (b) => b.textContent === 'Régler les taux',
      ) as HTMLButtonElement,
    );
    fireEvent.click(
      [...container.querySelectorAll('button')].find(
        (b) => b.textContent === 'Revenir aux taux en vigueur',
      ) as HTMLButtonElement,
    );
    await settle();

    // Trois chaînes vides : la route lit chacune comme un retour à null, donc le compte
    // suivra de nouveau la table le jour où une loi de finances la déplace. Trois zéros
    // auraient dit « rien n'est dû », ce qui est une autre réponse.
    expect(patch).toHaveBeenCalledWith('/accounts/acc-1', {
      taxSocialPct: '',
      taxIncomePct: '',
      taxMaturedIncomePct: '',
    });
  });
});
