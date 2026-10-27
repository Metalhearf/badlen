import { describe, it, expect } from 'vitest';
import { CATEGORY_RULES, matchCategory, matchCategoryIn, normalizeLabel } from './auto-categorize';
import { DEFAULT_TAXONOMY, INCOME_CATEGORIES, defaultName } from '../categories/default-taxonomy';

/** The sign an operation of this category really has, for the cases below. */
const OUT = -42;
const IN = 290;

describe('normalizeLabel', () => {
  it('uppercases and strips accents', () => {
    expect(normalizeLabel('Impôt Santé été')).toBe('IMPOT SANTE ETE');
  });
});

/**
 * Every rule names a category the default tree actually has.
 *
 * A rule pointing at a name the tree does not carry does not fail loudly:
 * `resolveCategoryIds` creates what it cannot find, so the operations are filed away
 * perfectly well, into a top-level category off the tree, next to the one they belonged
 * in. This test is what makes such a drift a red suite instead of a quiet second
 * taxonomy.
 */
describe('the rule table against the default tree', () => {
  const childrenOf = new Map(
    DEFAULT_TAXONOMY.map((n) => [n.key, (n.children ?? []).map((c) => c.key)]),
  );

  it('names an existing parent, and an existing child of that parent', () => {
    const unknown = CATEGORY_RULES.filter((r) => {
      const children = childrenOf.get(r.parent);
      if (!children) return true;
      return r.child !== undefined && !children.includes(r.child);
    }).map((r) => (r.child ? `${r.parent}/${r.child}` : r.parent));
    expect(unknown).toEqual([]);
  });

  it('still carries every pattern the flat table did', () => {
    // The table's own inventory. A regrouping that moves patterns between groups and
    // splits groups in two may not drop any along the way, and a pattern retired on
    // purpose comes here and says so.
    expect(CATEGORY_RULES.flatMap((r) => r.patterns).length).toBe(194);
  });
});

/**
 * The literal labels one pattern source stands for.
 *
 * A deliberately small grammar, and it throws on anything outside it rather than guess:
 * a pattern this cannot read has to be added here, which is the point: a silent skip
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

/**
 * A target read back in the words the screen uses.
 *
 * A rule names seed keys, and the cases below are stated in the names the reader sees,
 * on purpose: `Logement > Énergie` is what the table is about and `logement/energie` is
 * not, and going through `defaultName` makes every case check the key against the tree
 * as a side effect. A key the tree lost raises there and fails its case.
 *
 * In French, and the ruleset has no language: it matches a bank's wording against a seed
 * key and never reads a category name. The tree is read here only to put the cases in
 * words, so one language is enough and French is the one they were written in.
 */
const path = (t: { parent: string; child?: string } | null) =>
  t
    ? t.child
      ? `${defaultName('fr', t.parent)} > ${defaultName('fr', t.parent, t.child)}`
      : defaultName('fr', t.parent)
    : null;

/** The names of the income families, for the cases below, which are stated in names. */
const INCOME_FAMILY_NAMES = new Set([...INCOME_CATEGORIES].map((k) => defaultName('fr', k)));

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
  it('reads back the labels of the patterns that need a grammar', () => {
    // The reader of the list below has to be able to trust it, so the awkward shapes it
    // contains are spelled out here rather than left to be assumed.
    expect(labelsOf('UBER[ *_A-Z]*EATS')).toEqual(['UBEREATS', 'UBER EATS']);
    expect(labelsOf('SPORTS? CLUB')).toEqual(['SPORT CLUB', 'SPORTS CLUB']);
    expect(labelsOf('EUROPA[ -]?PARK')).toEqual(['EUROPAPARK', 'EUROPA PARK']);
    expect(labelsOf('BASIC ?FIT')).toEqual(['BASICFIT', 'BASIC FIT']);
    expect(labelsOf('\\bDISNEY(?!LAND)')).toEqual(['DISNEY']);
  });

  it('every pattern still answers its own rule', () => {
    const stolen: string[] = [];
    for (const rule of CATEGORY_RULES) {
      const own = path(rule);
      // At the sign an operation of this rule's category really carries: an income rule
      // is asked about money coming in, everything else about money going out. Asking
      // an income rule about a negative amount is the invariant's own test below, not a
      // shadowing one, and it would report every income pattern as stolen by null.
      const amount = INCOME_CATEGORIES.has(rule.parent) ? IN : OUT;
      for (const pattern of rule.patterns) {
        for (const label of labelsOf(pattern.source)) {
          const got = path(matchCategory(label, amount));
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
    // The streaming service, and the amusement park the streaming pattern would catch
    // three groups earlier without the rule written for it.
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
    // A transfer to a broker: the table names no pattern for one, so it is left
    // uncategorized rather than filed on a guess.
    ['VIR SEPA PARQUET DIRECT VRT PARQUET DIRECT 58210394', null],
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

  /**
   * The sign each case above really arrived with: what the tree files under income came
   * in, everything else left the account.
   *
   * Read off the expected path rather than written out per case, so a case added under
   * `Revenus` cannot be given the sign that contradicts it, and so the table stays about
   * the one thing it is about, which label reaches which category.
   */
  const amountOf = (expected: string | null) =>
    expected && INCOME_FAMILY_NAMES.has(expected.split(' > ')[0]!) ? IN : OUT;

  for (const [label, expected] of cases) {
    it(`${label} -> ${expected ?? 'null'}`, () => {
      expect(path(matchCategory(label, amountOf(expected)))).toBe(expected);
    });
  }

  it('income and unknown labels stay uncategorized when no rule matches', () => {
    expect(matchCategory('VIR SEPA MLLE ANNE DURAND', IN)).toBeNull();
    expect(matchCategory('Dépôt EUR', IN)).toBeNull();
  });
});

/**
 * No rule files money leaving the account under an income category.
 *
 * The bug that brought this in: `\bCAF\b` is the family-benefit agency, and it is also
 * every café whose name the banks truncate. `VIR SEPA CAF DE PARIS` is the institution,
 * `CB CAF DE PARIS FACT` is the brasserie, and after normalizeLabel the merchant
 * substring is character-for-character the institution's. Three card payments of one reader
 * were sitting in their income.
 *
 * Tightening the pattern would have been the wrong fix twice over: it cannot work, the
 * two strings being identical where they overlap, and it would have protected one
 * merchant of one family. The discriminator is the sign, and it is absolute: a salary, a
 * benefit, a pension, a bonus, a dividend, a rent received, a refund, not one of them is
 * ever paid out. So the rule is refused on the sign, for every income family at once,
 * including the ones no pattern names yet.
 *
 * The mirror is NOT implemented and is not symmetrical: an expense category matching a
 * positive amount is usually a refund, sometimes a correction, sometimes a card payment
 * reversed by the merchant, and a shop refunding a return is a genuine `CB DECATHLON` at
 * +60 that belongs exactly where the pattern puts it. "Never" holds one way only, so the
 * guard runs one way only.
 */
describe('the sign invariant', () => {
  it('the café is not income at -58, the agency still is at +290', () => {
    expect(path(matchCategory('CB CAF DE PARIS FACT', -58))).toBeNull();
    expect(path(matchCategory('VIR SEPA CAF DE PARIS', 290))).toBe(
      'Revenus > Allocations et aides',
    );
  });

  it('refuses income on an amount it was not given, rather than filing it', () => {
    // The compiler refuses a caller that omits the amount, and apps/api/tsconfig.json
    // excludes `src/**/*.test.ts`, so that refusal never reaches a test file. This is the
    // other half: the guard reads `!(amount > 0)`, so an absent or unreadable amount is
    // refused like a negative one and the protection cannot be lost by forgetting it.
    const rules = [{ parent: 'revenus', child: 'salaire', patterns: [/SALAIRE/] }];
    expect(matchCategoryIn(rules, 'VIR SEPA SALAIRE', undefined as unknown as number)).toBeNull();
    expect(matchCategoryIn(rules, 'VIR SEPA SALAIRE', Number.NaN)).toBeNull();
    expect(matchCategoryIn(rules, 'VIR SEPA SALAIRE', 0)).toBeNull();
  });

  it('leaves the three card payments that surfaced out of the income', () => {
    // The three shapes the truncation really arrives in: the bare name, a second café
    // behind the same four letters, and one reached through a payment terminal.
    expect(matchCategory('CB CAF DE PARIS FACT 180521', -58)).toBeNull();
    expect(matchCategory('CB CAF DE LA PLACE FACT 070218', -12.4)).toBeNull();
    expect(matchCategory('CARTE 06/05/23 ZETTLE_*ONDINE CAF CB*0000', -27)).toBeNull();
  });

  it('holds for every pattern of every income rule the table ships', () => {
    // Not one label of one merchant: every label every income pattern stands for is put
    // through at a negative amount, and none of them may come back as income.
    const filed: string[] = [];
    for (const rule of CATEGORY_RULES.filter((r) => INCOME_CATEGORIES.has(r.parent))) {
      for (const pattern of rule.patterns) {
        for (const label of labelsOf(pattern.source)) {
          const got = matchCategory(label, OUT);
          if (got && INCOME_CATEGORIES.has(got.parent)) filed.push(`/${pattern.source}/ ${label}`);
        }
      }
    }
    expect(filed).toEqual([]);
    // And the guard is not a matcher that answers null to everything: the same labels at
    // a positive amount still reach their rule.
    for (const rule of CATEGORY_RULES.filter((r) => INCOME_CATEGORIES.has(r.parent))) {
      for (const pattern of rule.patterns) {
        for (const label of labelsOf(pattern.source)) {
          expect([label, path(matchCategory(label, IN))]).toEqual([label, path(rule)]);
        }
      }
    }
  });

  /**
   * One case per income family of the tree, not per merchant.
   *
   * `Revenus` is the only family the shipped table names a rule for, so proving the
   * invariant on CATEGORY_RULES alone would prove it there and say nothing about the
   * other two. Each family is therefore given a rule of its own, through
   * `matchCategoryIn`, with a label its category really produces. The map has to name
   * every family: a family added to the "Recettes" section of the tree fails this test
   * until it has a case, which is what keeps the two from drifting apart.
   */
  const labelByFamily: Record<string, string> = {
    revenus: 'VIR SEPA CAF DE PARIS',
    'revenus-du-patrimoine': 'VIR SEPA DIVIDENDES ACTIONS 2024',
    remboursements: 'VIR SEPA CPAM REMBOURSEMENT SOINS',
  };

  it('names every income family of the tree', () => {
    expect(Object.keys(labelByFamily).sort()).toEqual([...INCOME_CATEGORIES].sort());
  });

  for (const family of INCOME_CATEGORIES) {
    it(`${defaultName('fr', family)}: refused at -100, filed at +100`, () => {
      const label = labelByFamily[family]!;
      const rules = [{ parent: family, patterns: [new RegExp(normalizeLabel(label))] }];
      expect(matchCategoryIn(rules, label, -100)).toBeNull();
      expect(matchCategoryIn(rules, label, 100)).toMatchObject({ parent: family });
    });
  }

  it('leaves the two-way categories alone, in both directions', () => {
    // `Épargne et placements` and `Mouvements internes` are the third section of the
    // tree, and their nature is to run both ways: a deposit is negative, taking the
    // money back off is positive. This is why the guard is built on INCOME_CATEGORIES
    // and not on NON_EXPENSE_CATEGORIES, which holds those two.
    const deposit = 'BB12 K40X QPLM ZRTW KRAKEN.COM';
    expect(path(matchCategory(deposit, -1000))).toBe('Épargne et placements > Cryptoactifs');
    expect(path(matchCategory(deposit, 1000))).toBe('Épargne et placements > Cryptoactifs');
    const cash = 'RETRAIT DAB 01/03/26 VALFLEURY CE CB*0000';
    expect(path(matchCategory(cash, -60))).toBe("Mouvements internes > Retrait d'espèces");
    expect(path(matchCategory(cash, 60))).toBe("Mouvements internes > Retrait d'espèces");
  });

  it('offers the operation to the rules below the one it refused', () => {
    // The refusal is of one reading, not of the operation: a label carrying both an
    // income keyword and an expense one still reaches the expense rule. Here the
    // truncated café sits next to a supermarket, and the groceries rule, which the table
    // places above the income group, is not reached through the refusal but the label
    // would otherwise have stopped at `Revenus` had the income group come first.
    expect(
      path(
        matchCategoryIn(
          [
            { parent: 'revenus', child: 'allocations-et-aides', patterns: [/\bCAF\b/] },
            { parent: 'vie-quotidienne', child: 'alimentation', patterns: [/FRANPRIX/] },
          ],
          'CB CAF DE PARIS FRANPRIX',
          -20,
        ),
      ),
    ).toBe('Vie quotidienne > Alimentation');
  });
});
