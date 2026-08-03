import { describe, it, expect } from 'vitest';
import { CATEGORY_RULES, matchCategory, normalizeLabel } from './auto-categorize';
import { DEFAULT_TAXONOMY } from '../categories/default-taxonomy';

describe('normalizeLabel', () => {
  it('uppercases and strips accents', () => {
    expect(normalizeLabel('Impôt Santé été')).toBe('IMPOT SANTE ETE');
  });
});

/**
 * Every rule names a category the default tree actually has.
 *
 * This is the failure the whole re-accord was about. The table used to name the ten
 * flat categories plus four it invented on the spot, and eleven of those thirteen
 * name nothing a new account is given any more. A rule pointing at a missing name
 * does not fail loudly: `resolveCategoryIds` creates what it cannot find, so the
 * operations were filed away perfectly well, into a top-level category off the tree,
 * next to the one they belonged in. This test is what makes the next such drift a
 * red suite instead of a quiet second taxonomy.
 */
describe('the rule table against the default tree', () => {
  const childrenOf = new Map(DEFAULT_TAXONOMY.map((n) => [n.name, n.children ?? []]));

  it('names an existing parent, and an existing child of that parent', () => {
    const unknown = CATEGORY_RULES.filter((r) => {
      const children = childrenOf.get(r.parent);
      if (!children) return true;
      return r.child !== undefined && !children.includes(r.child);
    }).map((r) => (r.child ? `${r.parent} > ${r.child}` : r.parent));
    expect(unknown).toEqual([]);
  });

  it('still carries every pattern the flat table did', () => {
    // The re-accord moved 206 patterns between groups and split groups in two; it
    // was not allowed to drop any of them along the way.
    expect(CATEGORY_RULES.flatMap((r) => r.patterns).length).toBe(206);
  });
});

/**
 * Every label a pattern was written for reaches the rule that carries it.
 *
 * The first rule that matches wins, so a short pattern placed above a long one silently
 * takes the long one's operations: `DISNEY` in the streaming group caught "DISNEYLAND
 * PARIS" three groups above the amusement-park rule written for it, and a day at the park
 * was filed as a subscription. Nothing failed; the operation simply landed next door.
 *
 * A single case would only pin that one merchant. So each pattern is turned back into the
 * plain labels it was written to catch, and every one of them is put through
 * `matchCategory`: whatever answers something other than the rule the pattern belongs to
 * is a pattern above it eating its labels. That is the shape of the defect, not one
 * instance of it, and it holds for the 206 patterns already there and for the next one.
 *
 * Compared by the category, not by the rule: two groups file under `Numérique >
 * Hébergement et services en ligne`, and a label of one answered by the other is where it
 * belongs. The defect is an operation landing in the wrong category, not in the other of
 * two rules that name the same one.
 */
describe('no pattern is shadowed by an earlier one', () => {
  /**
   * The literal labels one pattern source stands for.
   *
   * A deliberately small grammar, and it throws on anything outside it rather than guess:
   * a pattern this cannot read has to be added here, which is the point — a silent skip
   * would leave the new pattern unchecked and the test still green. `\b` and a lookahead
   * add nothing to a label; an optional character yields both spellings, so `SPORTS? CLUB`
   * is checked as "SPORT CLUB" and "SPORTS CLUB".
   */
  function labelsOf(source: string): string[] {
    let out = [''];
    const append = (alternatives: string[]) => {
      out = out.flatMap((prefix) => alternatives.map((a) => prefix + a));
    };
    let i = 0;
    while (i < source.length) {
      const c = source[i]!;
      // A group, only ever a lookahead here: it constrains what follows without
      // spelling any of it, so it contributes no characters.
      if (c === '(') {
        if (source[i + 1] !== '?' || !'!='.includes(source[i + 2] ?? '')) {
          throw new Error(`capturing group in /${source}/: teach labelsOf what it means`);
        }
        i = source.indexOf(')', i) + 1;
        continue;
      }
      let atom: string;
      if (c === '\\') {
        const escaped = source[i + 1]!;
        i += 2;
        if (escaped === 'b') continue; // a word edge, not a character
        atom = escaped;
      } else if (c === '[') {
        const end = source.indexOf(']', i);
        // `A-Z` inside a class is any letter, which spells nothing in particular; a
        // range of punctuation is read as its first character.
        const set = source
          .slice(i + 1, end)
          .replace('A-Z', '')
          .replace(' -', ' ');
        i = end + 1;
        atom = set[0] ?? '';
      } else if ('|{}^$*.+?'.includes(c)) {
        throw new Error(`unhandled ${c} in /${source}/: teach labelsOf what it means`);
      } else {
        i += 1;
        atom = c;
      }
      const quantifier = source[i];
      if (quantifier === '?' || quantifier === '*') {
        i += 1;
        append(['', atom]);
      } else if (quantifier === '+') {
        i += 1;
        append([atom]);
      } else append([atom]);
    }
    return [...new Set(out)];
  }

  const path = (t: { parent: string; child?: string } | null) =>
    t ? (t.child ? `${t.parent} > ${t.child}` : t.parent) : null;

  it('reads back the labels of the patterns that need a grammar', () => {
    // The reader of the list below has to be able to trust it, so the awkward shapes it
    // contains are spelled out here rather than left to be assumed.
    expect(labelsOf('UBER[ *_A-Z]*EATS')).toEqual(['UBEREATS', 'UBER EATS']);
    expect(labelsOf('SPORTS? CLUB')).toEqual(['SPORT CLUB', 'SPORTS CLUB']);
    expect(labelsOf('EUROPA[ -]?PARK')).toEqual(['EUROPAPARK', 'EUROPA PARK']);
    expect(labelsOf('ULTRA\\.?CC')).toEqual(['NUAGEBOX', 'NUAGE.BOX']);
    expect(labelsOf('\\bDISNEY(?!LAND)')).toEqual(['DISNEY']);
  });

  it('every pattern still answers its own rule', () => {
    const stolen: string[] = [];
    for (const rule of CATEGORY_RULES) {
      const own = path(rule);
      for (const pattern of rule.patterns) {
        for (const label of labelsOf(pattern.source)) {
          const got = path(matchCategory(label));
          if (got !== own) stolen.push(`/${pattern.source}/ "${label}": ${own} taken by ${got}`);
        }
      }
    }
    expect(stolen).toEqual([]);
  });
});

describe('matchCategory', () => {
  const cases: Array<[string, string | null]> = [
    // Alimentation, a child of everyday life now
    ['CB FRANPRIX 1024 FACT 181119', 'Vie quotidienne > Alimentation'],
    ['CARTE 09/05/23 MONOPRIX CB*0000', 'Vie quotidienne > Alimentation'],
    ['CB COSTCO FRANCE', 'Vie quotidienne > Alimentation'],
    // Eating out (before Transport and groceries)
    ['CB UBER *EATS FACT 010121', 'Loisirs et sorties > Restaurants et bars'],
    ['CB MCDONALDS 115 2', 'Loisirs et sorties > Restaurants et bars'],
    ['CB BRASSERIE LA COMETE FACT 130821', 'Loisirs et sorties > Restaurants et bars'],
    // Getting about (UBER excluding EATS), and the car kept apart from the journey
    ['CB UBER *TRIP FACT 040821', 'Voyages et transports > Taxis'],
    ['PRLV SEPA NAVIGO ANNUEL - GIE COMUTITRES', 'Voyages et transports > Transports quotidiens'],
    ['CARTE 12/07/23 SNCF INTERNET CB*0000', 'Voyages et transports > Transports longue distance'],
    ['CARTE 21/09/25 SANEF 4 CB*0000', 'Auto et moto > Péages'],
    ['CARTE 09/05/23 TOTAL 4 CB*0000', 'Auto et moto > Carburant'],
    // Logement
    ['PRLV ELECTRICITE DE FRANCE', 'Logement > Énergie'],
    ['VIR INST AGENCE IMMO LOYERS', 'Logement > Loyer et charges'],
    // Subscriptions, split by what is subscribed to (AMAZON PRIME before AMAZON)
    ['CB SPOTIFY FRANCE FACT 090120', 'Numérique > Contenus en ligne'],
    ['CB AMAZON PRIME FR 2', 'Numérique > Contenus en ligne'],
    // The streaming service, and the amusement park that the streaming pattern used to
    // catch three groups before the rule written for it.
    ['CB DISNEY PLUS FR', 'Numérique > Contenus en ligne'],
    ['CARTE 12/07/25 DISNEYLAND PARIS CB*0000', 'Loisirs et sorties'],
    ['PRLV FREE TELECOM', 'Abonnements et téléphonie > Téléphonie'],
    ['PRLV ACBD FITNESS GRAND CERF PARIS 12', 'Loisirs et sorties > Club et association'],
    ['CB BLIZZARD EU204517', 'Numérique > Jeux vidéo'],
    // Purchases: the marketplace stops at the parent, the specialist names a child
    ['CB AMAZON PAYMENTS FACT 111116', 'Vie quotidienne'],
    ['CARTE 11/05/24 ADEO*LEROY MERLIN CB*0000', 'Vie quotidienne > Bricolage et jardinage'],
    ['CB DECATHLON 4', 'Vie quotidienne > Équipement sportif'],
    // Santé
    ['CB PHARMACIE DU LAVOIR 2', 'Santé > Pharmacie et laboratoire'],
    ['DOCTOLIB* DR AUBIER', 'Santé > Médecin et frais médicaux'],
    // Impôts et taxes
    ['PRLV SEPA DIRECTION GENERALE DES FINANCE SOLDE IMPOT REVENUS 2024', 'Impôts et taxes'],
    ['VIR SEPA DGFIP FINANCES PUBLIQU', 'Impôts et taxes'],
    // A withdrawal is a means of payment, so it is an internal move
    ['RETRAIT DAB 01/03/26 VALFLEURY CE CB*0000', "Mouvements internes > Retrait d'espèces"],
    // Revenus (trusted sources)
    ['VIR SEPA POLE EMPLOI DR PDL ALL', 'Revenus > Allocations et aides'],
    ['VIR SEPA CAF DE PARIS', 'Revenus > Allocations et aides'],
    // An exchange buys a holding, so it is a placement and not a digital expense
    ['BB12 K40X QPLM ZRTW KRAKEN.COM', 'Épargne et placements > Cryptoactifs'],
    [
      'VIR SEPA PARQUET DIRECT VRT PARQUET DIRECT 58210394',
      'Épargne et placements > Placements boursiers',
    ],
    // PayPal (generic processor) -> the everyday parent for lack of anything better
    ['PRLV PayPal Europe S.a.r.l. et C', 'Vie quotidienne'],
    // Hosting / cloud (national/international brands)
    ['CB SCALEWAY INVOICE', 'Numérique > Hébergement et services en ligne'],
    ['PRLV SEPA OVH SAS', 'Numérique > Hébergement et services en ligne'],
    ['CB AMAZON WEB SERVICES', 'Numérique > Hébergement et services en ligne'],
    // National ride-hailing
    ['CB HEETCH PARIS', 'Voyages et transports > Taxis'],
    ['CB TAXIFY', 'Voyages et transports > Taxis'],
    ['CB UBERFR_EATS UBE', 'Loisirs et sorties > Restaurants et bars'],
    ['CB IVS FRANCE PARIS', 'Loisirs et sorties > Restaurants et bars'],
    // People / local businesses: not handled by the generic ruleset (categorized in DB)
    ['VIR SEPA MR JEAN DUPONT', null],
    ['CB LA BINOUZE', null],
    ['VIR SEPA LEROY REMBOURSEMENT 10/22', null],
    ['CBAEURXGQJATOU', null],
  ];

  for (const [label, expected] of cases) {
    it(`${label} -> ${expected ?? 'null'}`, () => {
      const target = matchCategory(label);
      const path = target
        ? target.child
          ? `${target.parent} > ${target.child}`
          : target.parent
        : null;
      expect(path).toBe(expected);
    });
  }

  it('income and unknown labels stay uncategorized when no rule matches', () => {
    expect(matchCategory('VIR SEPA MLLE ANNE DURAND')).toBeNull();
    expect(matchCategory('Dépôt EUR')).toBeNull();
  });
});
