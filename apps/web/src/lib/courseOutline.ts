/**
 * The shape of the course without its text, for readers outside the Learn area:
 * `course.json` is hundreds of kilobytes per language and lazy. A lesson id is the key its
 * progress is stored under, so it never changes once published; a lesson rewritten away
 * goes to `RETIRED` in `courseLegacy.ts`. A copy, inventoried by `courseOutline.test.ts`.
 *
 * Chapters 4 to 8 still carry one lesson per former section, named after its title, until
 * they are rewritten into short lessons like the first three.
 */
export const COURSE_OUTLINE: { slug: string; lessons: string[] }[] = [
  {
    slug: 'arithmetique-du-long-terme',
    lessons: [
      'interets-composes',
      'regle-des-72',
      'versements-reguliers',
      'rendement-reel',
      'garantie-nominale',
      'cout-d-opportunite',
      'frais-composes',
      'impot-annuel',
      'impot-differe',
      'origine-du-rendement',
      'actif-sans-flux',
      'dividende',
      'levier',
      'moyenne-trompeuse',
      'deux-performances',
      'prime-de-risque',
      'rendement-trop-beau',
    ],
  },
  {
    slug: 'risque-horizon-allocation',
    lessons: [
      'volatilite',
      'perte-definitive',
      'prix-lisses',
      'repartition-d-abord',
      'risque-specifique',
      'doublons',
      'biais-domestique',
      'correlations-instables',
      'queues-epaisses',
      'horizon-actions',
      'capacite-et-tolerance',
      'risque-de-sequence',
      'plafonds-et-ordre',
      'reequilibrage',
      'regles-de-vente',
      'capital-cible',
      'retirer-en-vendant',
    ],
  },
  {
    slug: 'marches-cotes-propriete-et-creance',
    lessons: [
      'cours-affiche',
      'ordres',
      'ecart-achat-vente',
      'droits-de-l-actionnaire',
      'capitalisation',
      'detachement',
      'politique-de-distribution',
      'indice-regles',
      'indice-rotation',
      'obligation-pret',
      'taux-et-prix',
      'familles-d-obligations',
      'notation',
      'banque-centrale',
      'courbe-des-taux',
      'livrets-reglementes',
      'brut-ou-net',
      'fonds-monetaire',
      'fonds-en-euros',
      'garanties-des-depots',
    ],
  },
  {
    slug: 'supports-et-enveloppes',
    lessons: [
      'ce-que-montrent-les-comparaisons-de-gerants',
      'fonds-indiciels-mecanique-et-verifications',
      'replication-ecart-de-suivi-traitement-des-revenus',
      'ou-se-cachent-les-frais-et-qui-paie-le-conseil',
      'cinq-axes-pour-comparer-des-enveloppes',
      'ordre-de-remplissage-et-horloges-d-anciennete',
    ],
  },
  {
    slug: 'immobilier-et-credit',
    lessons: [
      'usage-ou-placement',
      'le-levier-et-le-cout-complet-de-la-dette',
      'rendement-flux-et-comparabilite',
      'acheter-puis-exploiter',
      'l-imposition-des-loyers',
      'pierre-papier',
    ],
  },
  {
    slug: 'actifs-numeriques-non-cote-tangibles',
    lessons: [
      'ce-que-detient-un-registre-distribue',
      'conservation-contrepartie-cout-d-execution',
      'le-cycle-de-vie-d-un-fonds-non-cote',
      'l-acces-plutot-que-la-classe-d-actifs',
      'participations-directes-et-biens-tangibles',
      'dimensionner-une-poche-a-perte-totale-plausible',
    ],
  },
  {
    slug: 'impot-du-foyer-et-transmission',
    lessons: [
      'bareme-taux-marginal-taux-moyen',
      'deduction-reduction-credit-trois-valeurs-differentes',
      'plus-values-une-assiette-par-nature-d-actif',
      'patrimoine-immobilier-taxe-et-effets-de-seuil',
      'transmission-reserve-abattements-demembrement',
      'le-calendrier-comme-variable-determinante',
    ],
  },
  {
    slug: 'flux-reserve-et-discipline',
    lessons: [
      'le-taux-d-epargne-comme-variable-de-commande',
      'diagnostic-des-flux-et-methodes-de-budget',
      'la-reserve-de-precaution',
      'frais-de-compte-incidents-et-depenses-recurrentes',
      'automatiser-plutot-que-decider',
      'capital-humain-et-ordre-des-operations',
    ],
  },
];

/** Lessons in the whole course: the denominator a share of it is read against. */
export const COURSE_LESSONS = COURSE_OUTLINE.reduce((n, c) => n + c.lessons.length, 0);
