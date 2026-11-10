import type { Progress } from './courseProgress';

/**
 * Where progress stored under an older shape of the course goes, so no reader loses a
 * lesson they went through or a question they got right. Content-free on purpose: the
 * sync runs on the settings page too, where the course text is not loaded.
 */

/**
 * The 48 sections as they were stored until the course became lessons: by chapter slug,
 * then by position. Frozen; it only ever reads old progress.
 */
export const LEGACY_SECTIONS: Record<string, string[]> = {
  'arithmetique-du-long-terme': [
    'la-duree-en-exposant',
    'nominal-reel-pouvoir-d-achat',
    'frais-et-frottement-fiscal',
    'l-origine-economique-d-un-rendement',
    'mesurer-un-resultat',
    'prime-de-risque-et-rendement-attendu',
  ],
  'risque-horizon-allocation': [
    'deux-risques-qui-ne-se-mesurent-pas-de-la-meme-facon',
    'le-risque-que-le-marche-ne-paie-pas',
    'correlations-instables-et-scenarios-extremes',
    'horizon-sequence-et-desensibilisation',
    'poches-plafonds-et-reequilibrage',
    'consommer-le-capital',
  ],
  'marches-cotes-propriete-et-creance': [
    'formation-des-prix-et-execution-des-ordres',
    'l-action-droits-dividendes-segments-de-taille',
    'indices-perimetre-ponderation-rotation',
    'l-obligation-coupon-portage-sensibilite-aux-taux',
    'qualite-de-credit-et-regime-monetaire',
    'tresorerie-remuneree-et-garanties',
  ],
  'supports-et-enveloppes': [
    'ce-que-montrent-les-comparaisons-de-gerants',
    'fonds-indiciels-mecanique-et-verifications',
    'replication-ecart-de-suivi-traitement-des-revenus',
    'ou-se-cachent-les-frais-et-qui-paie-le-conseil',
    'cinq-axes-pour-comparer-des-enveloppes',
    'ordre-de-remplissage-et-horloges-d-anciennete',
  ],
  'immobilier-et-credit': [
    'usage-ou-placement',
    'le-levier-et-le-cout-complet-de-la-dette',
    'rendement-flux-et-comparabilite',
    'acheter-puis-exploiter',
    'l-imposition-des-loyers',
    'pierre-papier',
  ],
  'actifs-numeriques-non-cote-tangibles': [
    'ce-que-detient-un-registre-distribue',
    'conservation-contrepartie-cout-d-execution',
    'le-cycle-de-vie-d-un-fonds-non-cote',
    'l-acces-plutot-que-la-classe-d-actifs',
    'participations-directes-et-biens-tangibles',
    'dimensionner-une-poche-a-perte-totale-plausible',
  ],
  'impot-du-foyer-et-transmission': [
    'bareme-taux-marginal-taux-moyen',
    'deduction-reduction-credit-trois-valeurs-differentes',
    'plus-values-une-assiette-par-nature-d-actif',
    'patrimoine-immobilier-taxe-et-effets-de-seuil',
    'transmission-reserve-abattements-demembrement',
    'le-calendrier-comme-variable-determinante',
  ],
  'flux-reserve-et-discipline': [
    'le-taux-d-epargne-comme-variable-de-commande',
    'diagnostic-des-flux-et-methodes-de-budget',
    'la-reserve-de-precaution',
    'frais-de-compte-incidents-et-depenses-recurrentes',
    'automatiser-plutot-que-decider',
    'capital-humain-et-ordre-des-operations',
  ],
};

/**
 * Lessons rewritten away, and what replaced them: going through the old one counts as
 * going through every successor, and a successor question counts as answered right once
 * every old question pointing at it was. `answer` is the old question's right option,
 * `right` the new one's, both frozen here because the old text is gone.
 */
export const RETIRED: Record<
  string,
  { lessons: string[]; questions: { answer: number; to: string; right: number }[] }
> = {
  'la-duree-en-exposant': {
    lessons: ['interets-composes', 'regle-des-72', 'versements-reguliers'],
    questions: [
      { answer: 1, to: 'interets-composes#0', right: 2 },
      { answer: 0, to: 'versements-reguliers#0', right: 0 },
    ],
  },
  'nominal-reel-pouvoir-d-achat': {
    lessons: ['rendement-reel', 'garantie-nominale', 'cout-d-opportunite'],
    questions: [
      { answer: 2, to: 'rendement-reel#0', right: 1 },
      { answer: 1, to: 'garantie-nominale#0', right: 2 },
    ],
  },
  'frais-et-frottement-fiscal': {
    lessons: ['frais-composes', 'impot-annuel', 'impot-differe'],
    questions: [
      { answer: 0, to: 'frais-composes#0', right: 1 },
      { answer: 2, to: 'impot-differe#0', right: 0 },
    ],
  },
  'l-origine-economique-d-un-rendement': {
    lessons: ['origine-du-rendement', 'actif-sans-flux', 'dividende', 'levier'],
    questions: [
      { answer: 0, to: 'dividende#0', right: 2 },
      { answer: 2, to: 'actif-sans-flux#0', right: 1 },
    ],
  },
  'mesurer-un-resultat': {
    lessons: ['moyenne-trompeuse', 'deux-performances'],
    questions: [
      { answer: 1, to: 'moyenne-trompeuse#0', right: 0 },
      { answer: 2, to: 'deux-performances#0', right: 2 },
    ],
  },
  'prime-de-risque-et-rendement-attendu': {
    lessons: ['prime-de-risque', 'rendement-trop-beau'],
    questions: [
      { answer: 0, to: 'prime-de-risque#0', right: 1 },
      { answer: 1, to: 'prime-de-risque#0', right: 1 },
    ],
  },
  'deux-risques-qui-ne-se-mesurent-pas-de-la-meme-facon': {
    lessons: ['volatilite', 'perte-definitive', 'prix-lisses', 'repartition-d-abord'],
    questions: [
      { answer: 0, to: 'perte-definitive#0', right: 0 },
      { answer: 2, to: 'prix-lisses#0', right: 2 },
    ],
  },
  'le-risque-que-le-marche-ne-paie-pas': {
    lessons: ['risque-specifique', 'doublons', 'biais-domestique'],
    questions: [
      { answer: 1, to: 'risque-specifique#0', right: 1 },
      { answer: 2, to: 'doublons#0', right: 2 },
    ],
  },
  'correlations-instables-et-scenarios-extremes': {
    lessons: ['correlations-instables', 'queues-epaisses'],
    questions: [
      { answer: 0, to: 'correlations-instables#0', right: 0 },
      { answer: 2, to: 'queues-epaisses#0', right: 2 },
    ],
  },
  'horizon-sequence-et-desensibilisation': {
    lessons: ['horizon-actions', 'capacite-et-tolerance', 'risque-de-sequence'],
    questions: [
      { answer: 1, to: 'capacite-et-tolerance#0', right: 1 },
      { answer: 0, to: 'risque-de-sequence#0', right: 0 },
    ],
  },
  'poches-plafonds-et-reequilibrage': {
    lessons: ['plafonds-et-ordre', 'reequilibrage', 'regles-de-vente'],
    questions: [
      { answer: 1, to: 'plafonds-et-ordre#0', right: 1 },
      { answer: 0, to: 'reequilibrage#0', right: 0 },
    ],
  },
  'consommer-le-capital': {
    lessons: ['capital-cible', 'retirer-en-vendant'],
    questions: [
      { answer: 1, to: 'capital-cible#0', right: 1 },
      { answer: 0, to: 'retirer-en-vendant#0', right: 0 },
    ],
  },
  'formation-des-prix-et-execution-des-ordres': {
    lessons: ['cours-affiche', 'ordres', 'ecart-achat-vente'],
    questions: [
      { answer: 2, to: 'ordres#0', right: 2 },
      { answer: 0, to: 'ecart-achat-vente#0', right: 0 },
    ],
  },
  'l-action-droits-dividendes-segments-de-taille': {
    lessons: [
      'droits-de-l-actionnaire',
      'capitalisation',
      'detachement',
      'politique-de-distribution',
    ],
    questions: [
      { answer: 1, to: 'droits-de-l-actionnaire#0', right: 1 },
      { answer: 2, to: 'detachement#0', right: 2 },
    ],
  },
  'indices-perimetre-ponderation-rotation': {
    lessons: ['indice-regles', 'indice-rotation'],
    questions: [
      { answer: 0, to: 'indice-regles#0', right: 0 },
      { answer: 1, to: 'indice-rotation#0', right: 1 },
    ],
  },
  'l-obligation-coupon-portage-sensibilite-aux-taux': {
    lessons: ['obligation-pret', 'taux-et-prix', 'familles-d-obligations'],
    questions: [
      { answer: 2, to: 'obligation-pret#0', right: 2 },
      { answer: 0, to: 'taux-et-prix#0', right: 2 },
    ],
  },
  'qualite-de-credit-et-regime-monetaire': {
    lessons: ['notation', 'banque-centrale', 'courbe-des-taux'],
    questions: [
      { answer: 1, to: 'notation#0', right: 1 },
      { answer: 2, to: 'courbe-des-taux#0', right: 2 },
    ],
  },
  'tresorerie-remuneree-et-garanties': {
    lessons: [
      'livrets-reglementes',
      'brut-ou-net',
      'fonds-monetaire',
      'fonds-en-euros',
      'garanties-des-depots',
    ],
    questions: [
      { answer: 0, to: 'brut-ou-net#0', right: 0 },
      { answer: 1, to: 'fonds-en-euros#0', right: 1 },
    ],
  },
  'ce-que-montrent-les-comparaisons-de-gerants': {
    lessons: ['gestion-active', 'ecarts-flatteurs'],
    questions: [
      { answer: 1, to: 'gestion-active#0', right: 1 },
      { answer: 2, to: 'ecarts-flatteurs#0', right: 2 },
    ],
  },
  'fonds-indiciels-mecanique-et-verifications': {
    lessons: ['fonds-indiciel', 'fonds-cote-ou-non', 'document-d-information'],
    questions: [
      { answer: 0, to: 'fonds-indiciel#0', right: 0 },
      { answer: 2, to: 'document-d-information#0', right: 2 },
    ],
  },
  'replication-ecart-de-suivi-traitement-des-revenus': {
    lessons: ['replication', 'ecart-de-suivi', 'capitalisant-distribuant'],
    questions: [
      { answer: 1, to: 'replication#0', right: 1 },
      { answer: 0, to: 'capitalisant-distribuant#0', right: 0 },
    ],
  },
  'ou-se-cachent-les-frais-et-qui-paie-le-conseil': {
    lessons: ['frais-deux-niveaux', 'qui-paie-le-conseil', 'produits-structures'],
    questions: [
      { answer: 2, to: 'frais-deux-niveaux#0', right: 2 },
      { answer: 1, to: 'qui-paie-le-conseil#0', right: 1 },
    ],
  },
  'cinq-axes-pour-comparer-des-enveloppes': {
    lessons: ['cinq-axes', 'compte-titres', 'pea', 'assurance-vie', 'per', 'abondement'],
    questions: [
      { answer: 0, to: 'cinq-axes#0', right: 0 },
      { answer: 2, to: 'per#0', right: 2 },
    ],
  },
  'ordre-de-remplissage-et-horloges-d-anciennete': {
    lessons: ['ouvrir-tot', 'vieux-contrat', 'ordre-de-remplissage'],
    questions: [
      { answer: 1, to: 'ouvrir-tot#0', right: 1 },
      { answer: 0, to: 'vieux-contrat#0', right: 0 },
    ],
  },
  'usage-ou-placement': {
    lessons: ['residence-principale', 'frais-d-entree', 'acheter-ou-louer'],
    questions: [
      { answer: 1, to: 'residence-principale#0', right: 1 },
      { answer: 2, to: 'acheter-ou-louer#0', right: 1 },
    ],
  },
  'le-levier-et-le-cout-complet-de-la-dette': {
    lessons: [
      'levier-immobilier',
      'capacite-d-emprunt',
      'negocier-le-credit',
      'cout-complet',
      'credit-lombard',
    ],
    questions: [
      { answer: 0, to: 'levier-immobilier#0', right: 0 },
      { answer: 1, to: 'credit-lombard#0', right: 1 },
    ],
  },
  'rendement-flux-et-comparabilite': {
    lessons: ['rendement-brut-net', 'tri-immobilier', 'flux-de-tresorerie', 'emplacement-et-types'],
    questions: [
      { answer: 1, to: 'rendement-brut-net#0', right: 1 },
      { answer: 0, to: 'tri-immobilier#0', right: 2 },
    ],
  },
  'acheter-puis-exploiter': {
    lessons: ['de-l-offre-a-l-acte', 'baux', 'solvabilite', 'encadrement-et-dpe'],
    questions: [
      { answer: 1, to: 'de-l-offre-a-l-acte#0', right: 1 },
      { answer: 0, to: 'baux#0', right: 0 },
    ],
  },
  'l-imposition-des-loyers': {
    lessons: ['nu-ou-meuble', 'amortissement', 'lmp', 'societe-civile'],
    questions: [
      { answer: 2, to: 'amortissement#0', right: 2 },
      { answer: 1, to: 'lmp#0', right: 1 },
    ],
  },
  'pierre-papier': {
    lessons: [
      'pierre-papier-vehicules',
      'scpi-frais',
      'scpi-liquidite',
      'nue-propriete',
      'scpi-en-assurance-vie',
    ],
    questions: [
      { answer: 2, to: 'scpi-frais#0', right: 2 },
      { answer: 0, to: 'scpi-liquidite#0', right: 0 },
    ],
  },
  'ce-que-detient-un-registre-distribue': {
    lessons: [
      'registre-distribue',
      'preuve-de-travail',
      'preuve-d-enjeu',
      'emission-plafonnee',
      'familles-de-jetons',
    ],
    questions: [
      { answer: 1, to: 'registre-distribue#0', right: 1 },
      { answer: 2, to: 'familles-de-jetons#0', right: 2 },
    ],
  },
  'conservation-contrepartie-cout-d-execution': {
    lessons: ['phrase-de-recuperation', 'plateforme-et-creance', 'cout-d-execution'],
    questions: [
      { answer: 0, to: 'phrase-de-recuperation#0', right: 0 },
      { answer: 2, to: 'plateforme-et-creance#0', right: 2 },
    ],
  },
  'le-cycle-de-vie-d-un-fonds-non-cote': {
    lessons: ['engagement-et-appels', 'courbe-en-j', 'frais-du-non-cote', 'lbo-et-capital-risque'],
    questions: [
      { answer: 1, to: 'courbe-en-j#0', right: 1 },
      { answer: 0, to: 'engagement-et-appels#0', right: 0 },
    ],
  },
  'l-acces-plutot-que-la-classe-d-actifs': {
    lessons: ['dispersion-des-gerants', 'acces-rationne', 'tri-et-multiple', 'petits-tickets'],
    questions: [
      { answer: 2, to: 'dispersion-des-gerants#0', right: 2 },
      { answer: 1, to: 'tri-et-multiple#0', right: 1 },
    ],
  },
  'participations-directes-et-biens-tangibles': {
    lessons: ['dilution', 'objets-de-collection', 'indices-de-l-art'],
    questions: [
      { answer: 0, to: 'dilution#0', right: 0 },
      { answer: 2, to: 'indices-de-l-art#0', right: 2 },
    ],
  },
  'dimensionner-une-poche-a-perte-totale-plausible': {
    lessons: ['perte-acceptable', 'delais-de-sortie'],
    questions: [
      { answer: 1, to: 'delais-de-sortie#0', right: 1 },
      { answer: 0, to: 'perte-acceptable#0', right: 0 },
    ],
  },
  'bareme-taux-marginal-taux-moyen': {
    lessons: ['bareme', 'quotient-familial', 'revenu-de-reference', 'cout-d-un-euro-de-salaire'],
    questions: [
      { answer: 0, to: 'bareme#0', right: 0 },
      { answer: 2, to: 'revenu-de-reference#0', right: 2 },
    ],
  },
  'deduction-reduction-credit-trois-valeurs-differentes': {
    lessons: [
      'deduction-reduction-credit',
      'frais-reels-et-pensions',
      'services-et-dons',
      'niches-et-plafond',
    ],
    questions: [
      { answer: 2, to: 'deduction-reduction-credit#0', right: 2 },
      { answer: 1, to: 'niches-et-plafond#0', right: 1 },
    ],
  },
  'plus-values-une-assiette-par-nature-d-actif': {
    lessons: [
      'pfu-et-bareme',
      'moins-values',
      'rachat-assurance-vie',
      'dividendes-etrangers',
      'crypto-fiscalite',
      'objets-et-collection',
      'plus-value-immobiliere',
    ],
    questions: [
      { answer: 1, to: 'rachat-assurance-vie#0', right: 1 },
      { answer: 2, to: 'dividendes-etrangers#0', right: 2 },
    ],
  },
  'patrimoine-immobilier-taxe-et-effets-de-seuil': {
    lessons: ['ifi', 'reduire-l-ifi'],
    questions: [
      { answer: 1, to: 'ifi#0', right: 1 },
      { answer: 0, to: 'reduire-l-ifi#0', right: 0 },
    ],
  },
  'transmission-reserve-abattements-demembrement': {
    lessons: [
      'testament-et-reserve',
      'droits-de-succession',
      'donations-quinze-ans',
      'demembrement-et-titres',
      'assurance-vie-transmission',
    ],
    questions: [
      { answer: 2, to: 'droits-de-succession#0', right: 2 },
      { answer: 1, to: 'demembrement-et-titres#0', right: 1 },
    ],
  },
  'le-calendrier-comme-variable-determinante': {
    lessons: ['superposer-les-outils', 'liquidite-de-la-succession', 'regles-qui-changent'],
    questions: [
      { answer: 1, to: 'superposer-les-outils#0', right: 1 },
      { answer: 0, to: 'liquidite-de-la-succession#0', right: 0 },
    ],
  },
  'le-taux-d-epargne-comme-variable-de-commande': {
    lessons: ['taux-d-epargne', 'epargner-n-est-pas-investir', 'taux-d-epargne-et-duree'],
    questions: [
      { answer: 1, to: 'epargner-n-est-pas-investir#0', right: 1 },
      { answer: 2, to: 'taux-d-epargne-et-duree#0', right: 2 },
    ],
  },
  'diagnostic-des-flux-et-methodes-de-budget': {
    lessons: ['douze-mois', 'budget-base-zero', 'enveloppes', 'cinquante-trente-vingt'],
    questions: [
      { answer: 0, to: 'douze-mois#0', right: 1 },
      { answer: 1, to: 'budget-base-zero#0', right: 1 },
    ],
  },
  'la-reserve-de-precaution': {
    lessons: [
      'reserve-de-precaution',
      'support-de-reserve',
      'livrets-d-abord',
      'reserve-trop-grosse',
      'combler-l-ecart',
      'projet-date',
    ],
    questions: [
      { answer: 2, to: 'reserve-de-precaution#0', right: 2 },
      { answer: 0, to: 'livrets-d-abord#0', right: 0 },
    ],
  },
  'frais-de-compte-incidents-et-depenses-recurrentes': {
    lessons: ['frais-de-compte', 'frais-d-incident', 'abonnements', 'trois-cartes'],
    questions: [
      { answer: 2, to: 'frais-d-incident#0', right: 2 },
      { answer: 0, to: 'trois-cartes#0', right: 1 },
    ],
  },
  'automatiser-plutot-que-decider': {
    lessons: [
      'virement-programme',
      'investissement-programme',
      'meilleures-seances',
      'ecart-du-detenteur',
      'routine',
    ],
    questions: [
      { answer: 2, to: 'meilleures-seances#0', right: 0 },
      { answer: 0, to: 'ecart-du-detenteur#0', right: 0 },
    ],
  },
  'capital-humain-et-ordre-des-operations': {
    lessons: ['capital-humain', 'ordre-des-operations'],
    questions: [
      { answer: 1, to: 'capital-humain#0', right: 1 },
      { answer: 0, to: 'ordre-des-operations#0', right: 0 },
    ],
  },
};

/** A question's id: its lesson's, then its position in that lesson. */
export const questionId = (lesson: string, index: number) => `${lesson}#${index}`;

const lessonOf = (question: string) => question.slice(0, question.lastIndexOf('#'));
// Stored ids are the reader's: `constructor` must not find an Object member.
const retiredAs = (lesson: string) =>
  Object.hasOwn(RETIRED, lesson) ? RETIRED[lesson] : undefined;

/** Moves whatever sits on a retired lesson onto its successors; anything else stays. */
export function upgrade(p: Progress): Progress {
  const done = [...new Set(p.done.flatMap((id) => retiredAs(id)?.lessons ?? [id]))];
  const answers: Progress['answers'] = {};
  const reviews: Progress['reviews'] = {};
  for (const [q, pick] of Object.entries(p.answers)) if (!retiredAs(lessonOf(q))) answers[q] = pick;

  const sources = new Map<string, { from: string; answer: number; right: number }[]>();
  for (const [id, r] of Object.entries(RETIRED)) {
    r.questions.forEach((q, i) => {
      sources.set(q.to, [
        ...(sources.get(q.to) ?? []),
        { from: questionId(id, i), answer: q.answer, right: q.right },
      ]);
    });
  }
  for (const [to, from] of sources) {
    if (to in answers || !from.some((s) => s.from in p.answers)) continue;
    if (from.every((s) => p.answers[s.from] === s.answer)) answers[to] = from[0]!.right;
  }

  for (const [q, review] of Object.entries(p.reviews)) {
    const retired = retiredAs(lessonOf(q));
    const to = retired ? retired.questions[Number(q.slice(q.lastIndexOf('#') + 1))]?.to : q;
    if (to) reviews[to] ??= review;
  }
  return { ...p, done, answers, reviews };
}

/** Progress stored by section, before the course had lessons. */
export function fromLegacy(
  read: Record<string, number[]>,
  quiz: Record<string, Record<string, (number | null)[]>>,
): Progress {
  const done = Object.entries(read).flatMap(([slug, list]) =>
    list.map((i) => LEGACY_SECTIONS[slug]?.[i]).filter((id): id is string => id !== undefined),
  );
  const answers: Progress['answers'] = {};
  for (const [slug, sections] of Object.entries(quiz)) {
    for (const [si, picks] of Object.entries(sections)) {
      const id = LEGACY_SECTIONS[slug]?.[Number(si)];
      if (!id || !Array.isArray(picks)) continue;
      picks.forEach((pick, qi) => {
        if (typeof pick === 'number') answers[questionId(id, qi)] = pick;
      });
    }
  }
  return upgrade({ done, answers, reviews: {} });
}
