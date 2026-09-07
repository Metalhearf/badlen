import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';

const { FiscalEstimate } = await import('./FiscalEstimate');
const i18n = (await import('../../i18n')).default;

/**
 * L'impôt latent, à l'échelle du compte qui décide de son taux.
 *
 * Le bloc vivait sur /positions, au-dessus d'un portefeuille entier : un PEA, un
 * compte-titres et une assurance-vie y étaient additionnés sous un seul taux, qui
 * n'était le bon pour aucun des trois. Ce qui est vérifié ici, c'est justement ce que
 * ce déménagement rend possible : le même gain ne produit pas le même impôt selon
 * l'enveloppe, et la carte dit dans laquelle des quatre situations ce compte se trouve.
 *
 * RÈGLE DE CE FICHIER, ET DE CELUI DE LA CARTE DES TAUX À CÔTÉ :
 *
 * Quand un test couvre une phrase affichée conditionnellement, il doit rendre l'état où
 * cette phrase serait FAUSSE si elle était servie. Vérifier qu'elle apparaît là où elle est
 * vraie ne prouve rien : c'est la condition qu'on teste, pas la phrase.
 */
beforeAll(async () => {
  await i18n.changeLanguage('fr');
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

/** Une ligne réduite à ce que le calcul lui demande : sa plus-value latente. */
function line(gainAbs: number | null) {
  return { id: 'h1', gainAbs } as never;
}

/** Le 15 août 2026, pour que la maturité d'une enveloppe soit une date et non l'heure. */
const NOW = new Date('2026-08-15T12:00:00Z').getTime();

function draw(over: {
  gains?: (number | null)[];
  type?: string;
  openedAt?: string | null;
  /** Ce que le lecteur a corrigé sur ce compte. Absent : le cas courant, par défaut. */
  rates?: {
    taxSocialPct?: string | null;
    taxIncomePct?: string | null;
    taxMaturedIncomePct?: string | null;
  };
  /** Un compte clos : il se lit et ne s'écrit plus. */
  archived?: boolean;
}) {
  const { gains = [10000], type = 'pea', openedAt = null, rates, archived } = over;
  return render(
    <FiscalEstimate
      lines={gains.map(line)}
      type={type}
      openedAt={openedAt}
      rates={rates}
      archived={archived}
      now={NOW}
    />,
  );
}

function said(container: HTMLElement) {
  return container.textContent?.replace(/\s+/g, ' ') ?? '';
}

describe("l'impot latent d'un compte", () => {
  it('ne dessine rien quand aucune ligne du compte nest en plus-value', () => {
    const { container } = draw({ gains: [null, -400, 0] });
    expect(container.innerHTML).toBe('');
  });

  it('applique le taux plein sur un PEA qui na pas atteint ses cinq ans', () => {
    const { container } = draw({ type: 'pea', openedAt: '2024-01-01', gains: [10000] });

    // 12,8 % d'impôt plus 18,6 % de prélèvements sociaux.
    expect(said(container)).toContain('3 140,00');
    // À maturité il ne reste que les prélèvements sociaux, et l'écart est l'argument.
    expect(said(container)).toContain('1 860,00');
    expect(said(container)).toContain('1 280,00');
    expect(said(container)).toContain('Le seuil des 5 ans est atteint le 01 janv. 2029');
  });

  it('sen tient aux prelevements sociaux sur un PEA deja mur, et le dit', () => {
    const { container } = draw({ type: 'pea', openedAt: '2018-03-04', gains: [10000] });

    expect(said(container)).toContain('1 860,00');
    // La date du cap et le taux réduit sont deux propositions composées, et l'état où le
    // taux a vraiment baissé est le seul qui gagne la seconde.
    expect(said(container)).toContain(
      "Le seuil des 5 ans est passé. Le taux réduit s'applique déjà, il n'y a plus rien à attendre de la durée.",
    );
    // Plus rien à attendre de la durée : le chiffre à maturité est celui d'aujourd'hui
    // et l'économie un zéro, donc les deux tuiles s'en vont plutôt que de le répéter.
    expect(said(container)).not.toContain('À maturité');
    expect(said(container)).not.toContain('Économie en attendant');
  });

  it("garde son propre taux social a l'assurance-vie, et son seuil de huit ans", () => {
    const { container } = draw({ type: 'av', openedAt: '2025-06-30', gains: [10000] });

    // 12,8 % + 17,2 % avant le cap.
    expect(said(container)).toContain('3 000,00');
    // Et 17,2 % + 7,5 % après : l'impôt tombe à 7,5 % au-delà de l'abattement, il ne
    // disparaît pas. La carte affichait 1 720,00 jusqu'au 6 septembre 2026, contre le
    // cours embarqué dans le même produit ; c'est la seule valeur que ce chantier déplace.
    expect(said(container)).toContain('2 470,00');
    expect(said(container)).not.toContain('1 720,00');
    expect(said(container)).toContain('Le seuil des 8 ans est atteint le 30 juin 2033');
  });

  /**
   * Le cas courant est un défaut, pas une règle : trois colonnes nullables sur le compte
   * le remplacent, et rien d'autre. Un foyer dont l'abattement couvre toute la plus-value
   * met l'impôt à zéro et garde ses prélèvements sociaux.
   */
  it('applique les taux que le lecteur a corriges sur ce compte', () => {
    const { container } = draw({
      type: 'av',
      openedAt: '2015-01-01',
      gains: [10000],
      rates: { taxMaturedIncomePct: '0' },
    });

    // Mûre depuis 2023 : 17,2 % de prélèvements sociaux et plus rien d'autre.
    expect(said(container)).toContain('1 720,00');
    expect(said(container)).toContain('Le seuil des 8 ans est passé');
  });

  /**
   * Un seuil n'est un levier que si le taux d'après est vraiment plus bas, et rien ne le
   * garantit plus depuis que les trois taux se règlent. Le cas nommé par la loi : au-delà
   * de 150 000 EUR de versements, l'impôt d'une assurance-vie mûre reste à 12,8 %, donc le
   * cap des huit ans ne fait plus rien gagner. La carte doit cesser de dessiner une
   * économie de zéro en vert sous « c'est ce que la patience vous fait gagner ».
   */
  it('ne dessine aucune economie quand le taux dapres le seuil nest pas plus bas', () => {
    const { container } = draw({
      type: 'av',
      openedAt: '2025-06-30',
      gains: [10000],
      rates: { taxMaturedIncomePct: '12.8' },
    });

    // Le taux plein, une seule fois : 17,2 % + 12,8 %.
    expect(said(container)).toContain('3 000,00');
    expect(said(container)).not.toContain('À maturité');
    expect(said(container)).not.toContain('Économie en attendant');
    expect(said(container)).toContain("le taux d'après le seuil n'est pas plus bas");
    // Mais la date du cap reste écrite : c'est le jour où l'abattement annuel de ce
    // contrat s'ouvre, quel que soit le taux de l'autre côté. La carte dit seulement ce
    // qu'elle a comparé, et rien de plus.
    expect(said(container)).toContain('Le seuil des 8 ans est atteint le 30 juin 2033');
    expect(said(container)).not.toContain('ne change rien à cet impôt');
    // Et aucune réserve sur l'abattement : les deux tuiles d'après le cap ne sont pas
    // dessinées, et le chiffre qui reste est celui d'aujourd'hui, au taux plein.
    expect(said(container)).not.toContain('abattement');
  });

  it('ne promet rien non plus quand le taux dapres le seuil est plus haut', () => {
    const { container } = draw({
      type: 'av',
      openedAt: '2025-06-30',
      gains: [10000],
      rates: { taxMaturedIncomePct: '30' },
    });

    // 4 720,00 serait l'impôt d'après le seuil, et 3 000,00 - 4 720,00 une « économie »
    // de -1 720,00 affichée en vert. Ni l'un ni l'autre n'a sa place ici.
    expect(said(container)).not.toContain('4 720,00');
    expect(said(container)).not.toContain('1 720,00');
    expect(said(container)).toContain("le taux d'après le seuil n'est pas plus bas");
    expect(said(container)).toContain('Le seuil des 8 ans est atteint le 30 juin 2033');
  });

  /**
   * Le même constat une fois le cap passé : la carte affirmait « le taux réduit
   * s'applique déjà », ce qui suppose un taux réduit. Deux taux égaux n'en font pas un.
   */
  it('ne parle pas de taux reduit sur une enveloppe mure dont le taux na pas baisse', () => {
    const { container } = draw({
      type: 'av',
      openedAt: '2015-01-01',
      gains: [10000],
      rates: { taxMaturedIncomePct: '12.8' },
    });

    expect(said(container)).toContain('3 000,00');
    // Le cap est daté comme sur n'importe quel contrat mûr, et la phrase qui suit dit la
    // seule chose vérifiée : le taux d'après n'est pas plus bas.
    expect(said(container)).toContain('Le seuil des 8 ans est passé.');
    expect(said(container)).toContain("le taux d'après le seuil n'est pas plus bas");
    // Et surtout : aucune promesse de taux réduit, sous aucune forme. La carte l'affirmait
    // et le niait dans le même paragraphe.
    expect(said(container)).not.toContain('taux réduit');
  });

  it('dit la meme chose en anglais sur une enveloppe mure dont le taux na pas baisse', async () => {
    await i18n.changeLanguage('en');
    const { container } = draw({
      type: 'av',
      openedAt: '2015-01-01',
      gains: [10000],
      rates: { taxMaturedIncomePct: '12.8' },
    });

    expect(said(container)).toContain('The 8-year threshold is behind you.');
    expect(said(container)).toContain('the rate past the threshold is no lower');
    expect(said(container)).not.toContain('reduced rate');
    await i18n.changeLanguage('fr');
  });

  it('ne touche a que ce que le lecteur a corrige', () => {
    const { container } = draw({
      type: 'cto',
      gains: [10000],
      rates: { taxSocialPct: '10', taxIncomePct: null, taxMaturedIncomePct: null },
    });

    // 10 % de social, et les 12,8 % d'impôt du cas courant restent.
    expect(said(container)).toContain('2 280,00');
  });

  /**
   * La carte dit sur quoi elle repose. Une estimation qui applique un barème en silence
   * demande qu'on lui fasse confiance ; celle-ci nomme ses taux et dit qu'ils se règlent.
   */
  it('ecrit son hypothese sous les chiffres', () => {
    const { container } = draw({ type: 'pea', openedAt: '2024-01-01' });

    expect(said(container)).toContain(
      "Hypothèse : 31,4 % sur la TOTALITÉ de la plus-value (12,8 % d'impôt sur le revenu, 18,6 % de prélèvements sociaux).",
    );
    // La carte des taux est sur l'onglet Réglages du compte, avec le reste de ce qui s'y
    // règle, donc la phrase nomme cet onglet plutôt que le bas de celui-ci.
    expect(said(container)).toContain("Ces taux se règlent sur l'onglet Réglages");
    // Et pas un mot d'abattement : un PEA n'en porte aucun, et annoncer une facture plus
    // basse « s'il vous en reste un » inventerait un allègement que ce lecteur n'a pas.
    expect(said(container)).not.toContain('abattement');
  });

  /**
   * La réserve sur l'abattement qualifie un CHIFFRE et non un compte : elle est due partout
   * où la carte affiche un montant calculé au taux d'après le cap. Sur un contrat mûr,
   * `stillToWaitFor` est faux et il n'y a plus qu'un chiffre, celui du jour, calculé à
   * 24,7 % — c'est donc lui que la réserve qualifie, et une seule fois.
   */
  it('sert la reserve sur labattement a un contrat mur qui porte encore de limpot', () => {
    const { container } = draw({ type: 'av', openedAt: '2015-01-01' });

    expect(said(container)).toContain("Aucun abattement n'en est déduit");
    // Et pas la phrase des chiffres d'après le cap : les tuiles qu'elle nomme ne sont pas
    // dessinées ici, et réserver un montant absent ne dirait rien.
    expect(said(container)).not.toContain('du montant à maturité');
    expect(said(container).match(/Aucun abattement/g)?.length).toBe(1);
  });

  /**
   * Sur une assurance-vie qui n'a pas atteint ses huit ans, la réserve change de chiffre.
   *
   * L'abattement ne s'ouvre qu'au cap, donc le chiffre du jour ne doit rien promettre : un
   * rachat aujourd'hui coûte les 30 % pleins. Mais les deux autres tuiles sont par
   * construction des montants d'APRÈS le cap — 2 470,00 € à maturité, 530,00 € d'économie —
   * calculés sans abattement, quand pour une personne seule le montant réel serait
   * 1 720 + 7,5 % × (10 000 − 4 600) = 2 125,00 € et l'économie 875,00 €. Sans réserve, la
   * carte annonce 345 € d'impôt futur de trop et autant d'économie en moins : elle affaiblit
   * l'argument que ces deux tuiles existent pour porter.
   *
   * Et la réserve réserve, elle ne promet pas : l'abattement annuel se compte tous contrats
   * du foyer confondus, ce que cette application ne connaît pas. Un lecteur dont le foyer a
   * déjà racheté ailleurs cette année-là paiera exactement les 2 470,00 € affichés, donc la
   * phrase doit dire « peut être plus bas », comme sa sœur du contrat mûr dit « s'il vous en
   * reste un », et non annoncer l'allègement comme acquis.
   */
  it('reserve labattement sur les chiffres dapres le cap dun contrat jeune', () => {
    const { container } = draw({ type: 'av', openedAt: '2025-06-30' });

    expect(said(container)).toContain('Hypothèse : 30,0 % sur la TOTALITÉ de la plus-value');
    expect(said(container)).toContain('2 470,00');
    expect(said(container)).toContain('530,00');
    // La réserve du contrat mûr, celle qui qualifie le chiffre du jour, n'a rien à faire
    // ici : aujourd'hui rien n'est plus bas.
    expect(said(container)).not.toContain("Aucun abattement n'en est déduit");
    // Celle des chiffres d'après le cap, elle, est due.
    expect(said(container)).toContain("Aucun abattement n'est déduit du montant à maturité");
    // Et elle est portée au conditionnel : l'allègement dépend de ce qui reste d'abattement
    // au foyer, que Badlen ne connaît pas.
    expect(said(container)).toContain(
      "l'impôt peut être plus bas et l'économie plus grande s'il vous en reste un",
    );
    expect(said(container)).not.toContain("l'impôt sera plus bas");
    // Et une seule des deux : un chiffre réservé deux fois est le doublon d'avant.
    expect(said(container).match(/Aucun abattement/g)?.length).toBe(1);
  });

  /**
   * Et sur un contrat mûr dont le lecteur a saisi zéro d'impôt sur le revenu, l'abattement
   * ne désigne plus rien : il porte sur l'impôt, pas sur les prélèvements sociaux, qui
   * restent dus sur la totalité de la plus-value.
   */
  it('ne promet aucun abattement quand limpot sur le revenu saisi est nul', () => {
    const { container } = draw({
      type: 'av',
      openedAt: '2015-01-01',
      rates: { taxMaturedIncomePct: '0' },
    });

    expect(said(container)).toContain('1 720,00');
    expect(said(container)).not.toContain('abattement');
  });

  /** Aucune des trois autres enveloppes ne porte d'abattement, à aucun âge. */
  it('reserve l abattement a l enveloppe qui en porte un', () => {
    const flat = draw({ type: 'cto' });
    expect(said(flat.container)).toContain('Hypothèse : 31,4 % sur la TOTALITÉ de la plus-value');
    expect(said(flat.container)).not.toContain('abattement');
    cleanup();

    const plan = draw({ type: 'pea', openedAt: '2015-01-01' });
    expect(said(plan.container)).not.toContain('abattement');
    cleanup();

    const wallet = draw({ type: 'crypto_wallet' });
    expect(said(wallet.container)).not.toContain('abattement');
  });

  /**
   * Un compte archivé se lit et ne s'écrit plus : la carte des taux, en dessous, n'y montre
   * aucun bouton. La ligne d'hypothèse ne doit donc pas y envoyer le lecteur.
   *
   * Ce qui reste est ce qui est vrai d'un compte clos comme d'un compte ouvert : le taux
   * appliqué et l'assiette sur laquelle il l'est.
   */
  it('ne promet pas un reglage inatteignable sur un compte archive', () => {
    const { container } = draw({ type: 'pea', openedAt: '2024-01-01', archived: true });

    expect(said(container)).toContain(
      "Hypothèse : 31,4 % sur la TOTALITÉ de la plus-value (12,8 % d'impôt sur le revenu, 18,6 % de prélèvements sociaux).",
    );
    expect(said(container)).not.toContain('Ces taux se règlent sur ce compte');
  });

  /**
   * L'autre geste que cette carte proposait, et qui n'existe pas : « Renseignez-la dans la
   * fiche de ce compte ». Cette carte ne se dessine qu'à l'intérieur d'une enveloppe qui
   * tient des lignes, et là `AccountContents` ne dessine aucune fiche ; aucun écran de
   * l'application n'écrit `openedAt` sur un PEA ou une assurance-vie. La route l'accepte,
   * la porte n'existe pas. Le constat — pourquoi le seuil n'est pas daté — reste écrit,
   * l'invitation part, dans les deux états et pas seulement sur un compte clos.
   */
  it('ne renvoie plus vers une fiche qui n existe pas', () => {
    const open = draw({ type: 'pea', openedAt: null });
    expect(said(open.container)).toContain("Badlen ne connaît pas la date d'ouverture");
    expect(said(open.container)).not.toContain('Renseignez-la');
    expect(said(open.container)).not.toContain('fiche de ce compte');
    cleanup();

    const closed = draw({ type: 'pea', openedAt: null, archived: true });
    expect(said(closed.container)).toContain("Badlen ne connaît pas la date d'ouverture");
    expect(said(closed.container)).not.toContain('Renseignez-la');
  });

  it('ne propose aucune maturite sur une enveloppe qui nen a pas', () => {
    const { container } = draw({ type: 'cto', gains: [10000] });

    expect(said(container)).toContain('3 140,00');
    // Ni deuxième tuile ni troisième : le même chiffre répété et un zéro déguisé en levier.
    expect(said(container)).not.toContain('À maturité');
    expect(said(container)).not.toContain('Économie en attendant');
    expect(said(container)).toContain("Cette enveloppe n'a aucun seuil de durée");
  });

  it('dit quil manque la date douverture plutot que de dater le seuil au hasard', () => {
    const { container } = draw({ type: 'pea', openedAt: null, gains: [10000] });

    // Le taux plein s'applique, ce qui est le chiffre prudent, et la raison est dite.
    expect(said(container)).toContain('3 140,00');
    expect(said(container)).toContain("Badlen ne connaît pas la date d'ouverture");
  });

  it('ne compte que les plus-values positives du compte', () => {
    const { container } = draw({ type: 'cto', gains: [10000, -50000, null] });

    // Une moins-value ne rembourse pas l'impôt d'une autre ligne dans cette estimation.
    expect(said(container)).toContain('3 140,00');
  });

  /**
   * Les taux du chiffre d'aujourd'hui ne sont écrits qu'une fois, et à découvert.
   *
   * La carte les portait deux fois : derrière la marque de la première tuile ET dans la
   * ligne d'hypothèse, mêmes trois valeurs servies au même moment. C'est la ligne visible
   * qui reste, parce qu'un lecteur qui n'ouvre jamais une infobulle doit quand même
   * s'entendre dire à quel taux et sur quelle assiette ce montant a été calculé. La marque
   * de la seconde tuile, elle, explique un AUTRE chiffre — le taux d'après le seuil, que
   * rien d'autre ne cite — et reste donc en place.
   *
   * La réserve sur l'abattement n'entre pas dans ce compte : c'est une clause à part,
   * servie à la seule assurance-vie mûre qui porte encore de l'impôt, et le PEA rendu ici
   * ne la reçoit pas — les cas plus haut le prouvent dans les deux sens.
   */
  it('n ecrit qu une fois les taux du chiffre d aujourd hui', () => {
    const { container } = draw({ type: 'pea', openedAt: '2024-01-01' });

    // La ligne visible dit les trois taux et l'assiette, sans rien à ouvrir : c'est celle
    // qui reste.
    expect(screen.getByText(/Hypothèse : 31,4 % sur la TOTALITÉ de la plus-value/)).toBeTruthy();
    // Et la seconde copie des mêmes chiffres a disparu, texte comme marque.
    expect(said(container)).not.toContain('Estimation simplifiée sur les plus-values latentes');
    expect(screen.queryByRole('img', { name: /Estimation simplifiée/ })).toBeNull();
    // Aucune marque sur la tuile d'aujourd'hui, dont le chiffre est expliqué par la ligne
    // visible.
    const today = screen.getByText("Si vente aujourd'hui");
    expect(today.parentElement?.querySelector('[role="img"]')).toBeNull();
    // La marque de la tuile de maturité reste : elle explique un autre chiffre, le taux
    // d'après le seuil, que rien d'autre sur la carte ne cite.
    expect(screen.getByRole('img', { name: /passé le seuil des 5 ans/ })).toBeTruthy();
  });

  it('dit la meme chose en anglais', async () => {
    await i18n.changeLanguage('en');
    const { container } = draw({ type: 'pea', openedAt: '2024-01-01' });

    expect(said(container)).toContain('Tax (estimate)');
    expect(said(container)).toContain('At maturity (5 years)');
    expect(said(container)).toContain('The 5-year threshold is reached on');
    await i18n.changeLanguage('fr');
  });
});
