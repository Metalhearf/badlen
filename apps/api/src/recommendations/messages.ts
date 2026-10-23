import {
  CUSHION_SERENE_FROM,
  CUSHION_SERENE_TO,
  formatEur,
  formatNumber,
  formatPct,
  type Locale,
} from '@badlen/shared';

/**
 * Every sentence the advice engine can produce, in both languages.
 *
 * The copy lives server-side rather than as web i18n keys for the same reason the
 * insight cards do: the `/v1` API and the amount-masking privacy mode
 * both consume a ready-to-render string. Keeping the two languages side by side
 * here is also the only way to notice that one of them is missing a card.
 */

/** Numbers and dates, in the reader's punctuation. */
export function fmt(locale: Locale) {
  return {
    pct1: (n: number) => formatPct(n, { decimals: 1, locale }),
    pct0: (n: number) => formatPct(n, { decimals: 0, locale }),
    num1: (n: number) => formatNumber(n, { decimals: 1, locale }),
    eur: (v: string) => formatEur(v, { locale }),
    // A ceiling is a round figure the law wrote, so it is quoted without cents; what a
    // reader paid in is theirs and keeps them.
    eur0: (v: number) => formatEur(v, { decimals: 0, locale }),
    // Numeric date, unambiguous once the order follows the locale.
    date: (d: Date) =>
      new Intl.DateTimeFormat(locale === 'en' ? 'en-GB' : 'fr-FR', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        timeZone: 'UTC',
      }).format(d),
  };
}

interface Copy {
  diversification: {
    highTitle: string;
    high: (name: string, pct: string) => string;
    okTitle: string;
    ok: (name: string, pct: string) => string;
    goodTitle: string;
    good: (pct: string) => string;
  };
  liquidity: {
    lowTitle: string;
    low: (months: string) => string;
    highTitle: string;
    high: (months: string, share: string) => string;
    goodTitle: string;
    good: (months: string) => string;
    // The three verdicts once the reader has stated a cushion. The figure is then the one
    // their own accounts cover, so the sentence names the cushion rather than their
    // liquidities at large, and it names the months they asked to hold, because that is
    // what the reserve is measured against here. There is no fourth for a reserve past
    // the target: money held beyond a figure its reader chose is not a surplus this
    // service can name.
    cushionShortTitle: string;
    cushionShort: (months: string, target: number) => string;
    cushionNearTitle: string;
    cushionNear: (months: string, target: number) => string;
    cushionMetTitle: string;
    cushionMet: (months: string, target: number) => string;
    // The target met by a reader who still holds a lot of idle money. The months alone
    // cannot say that once the reserve is the size its owner asked for, so this one
    // sentence says both rather than letting a share-of-wealth card stand in for the
    // verdict.
    cushionMetIdle: (months: string, target: number, share: string) => string;
    shareTitle: string;
    share: (share: string) => string;
    months: (months: string) => string;
  };
  regularity: {
    goodTitle: string;
    good: (n: number) => string;
    irregularTitle: string;
    irregular: (n: number) => string;
    noneTitle: string;
    none: string;
    ofMonths: (n: number) => string;
  };
  crypto: {
    highTitle: string;
    high: (pct: string) => string;
    notableTitle: string;
    notable: (pct: string) => string;
    measuredTitle: string;
    measured: (pct: string) => string;
  };
  tax: {
    wrapper: (type: 'pea' | 'av') => string;
    matureTitle: (type: 'pea' | 'av') => string;
    /**
     * The milestone reached, in the two shapes it comes in: the wrapper whose gains owe no
     * income tax at all past the threshold, and the one whose income tax merely falls to a
     * reduced rate above an annual allowance nothing here models.
     *
     * Two functions and not one with a rate of zero in it, because they are two different
     * pieces of news and only one of them contains the word "exonérés". One sentence
     * covered both until September 2026 and told the holder of a mature assurance-vie
     * their gains were exempt from income tax, which they are not.
     *
     * Which of the two is served follows the rate, since a reader whose own allowance
     * covers their gains states zero and is then exempt in fact. What the reduced sentence
     * says the rate applies *above* follows the wrapper instead, and cannot follow the
     * rate: the annual allowance is the assurance-vie's, a PEA has none, and a reader who
     * states a rate on a mature plan would otherwise be told about an allowance that does
     * not exist for it. Hence the two arguments the reduced sentence takes and its sister
     * does not: `wrapper` is the envelope's name, composed once by `wrapper()` as for
     * every other sentence here, and `type` decides the allowance clause alone.
     */
    matureExempt: (
      wrapper: string,
      opened: string,
      years: number,
      at: string,
      social: string,
    ) => string;
    matureReduced: (
      wrapper: string,
      type: 'pea' | 'av',
      opened: string,
      years: number,
      at: string,
      social: string,
      income: string,
    ) => string;
    comingTitle: (type: 'pea' | 'av') => string;
    coming: (wrapper: string, opened: string, years: number, at: string) => string;
  };
  caps: {
    /**
     * The ceiling on what may be paid into an envelope, in the two states worth a card.
     *
     * Both sentences say the ceiling counts payments and nothing else, because that is
     * the half of the rule a holder acts on: an account sitting above its ceiling is the
     * ordinary end of a plan that worked, not a fault, and a card that let "full" read as
     * "finished earning" would push somebody to close it.
     */
    reachedTitle: string;
    reached: (name: string, paid: string, cap: string) => string;
    nearTitle: string;
    near: (name: string, paid: string, cap: string, left: string) => string;
    /**
     * The same ceiling on a passbook, where the application knows the balance and not the
     * payments, and where the two cannot be told apart: a balance is what was paid in plus
     * every year of interest since the account was opened.
     *
     * So neither sentence states what is left. `savingsNear` says "at least", which is the
     * one thing the balance establishes for certain -- interest has consumed none of the
     * ceiling, so the room left is never smaller -- and it says why in the same breath.
     * A figure given as exact here would be short by the interest, and a reader would stop
     * paying in before they had to.
     */
    savingsFullTitle: string;
    savingsFull: (name: string, balance: string, cap: string) => string;
    savingsNearTitle: string;
    savingsNear: (name: string, balance: string, cap: string, atLeast: string) => string;
  };
  fees: {
    title: string;
    detail: (amount: string, pct: string) => string;
  };
}

const FR: Copy = {
  diversification: {
    highTitle: 'Concentration élevée',
    high: (name, pct) =>
      `${name} pèse ${pct} de vos lignes investies. Même s'il s'agit d'un fonds large, une ligne aussi dominante concentre le risque (émetteur, zone, style). Diversifier sur d'autres supports le réduirait.`,
    okTitle: 'Diversification correcte',
    ok: (name, pct) =>
      `Votre plus grosse ligne (${name}) représente ${pct} de vos lignes. C'est réparti, gardez simplement un oeil sur cette concentration au fil des versements.`,
    goodTitle: 'Bonne diversification',
    good: (pct) =>
      `Aucune ligne ne dépasse ${pct} de vos lignes investies\u202f: le risque est bien réparti.`,
  },
  liquidity: {
    lowTitle: 'Matelas de sécurité limité',
    low: (months) =>
      `Vos liquidités couvrent environ ${months} mois de dépenses. Viser au moins ${CUSHION_SERENE_FROM} mois offre une réserve confortable avant d'investir davantage.`,
    highTitle: 'Liquidités abondantes',
    high: (months, share) =>
      `Vos liquidités couvrent environ ${months} mois de dépenses (${share} du patrimoine), au-delà d'un matelas de ${CUSHION_SERENE_FROM} à ${CUSHION_SERENE_TO} mois.`,
    goodTitle: 'Matelas de sécurité sain',
    good: (months) =>
      `Vos liquidités couvrent environ ${months} mois de dépenses\u202f: une réserve saine sans excès dormant.`,
    cushionShortTitle: 'Matelas de sécurité à construire',
    cushionShort: (months, target) =>
      `Le compte qui finance votre matelas de sécurité couvre environ ${months} mois de dépenses, pour une cible de ${target} mois.`,
    cushionNearTitle: 'Matelas de sécurité en approche',
    cushionNear: (months, target) =>
      `Le compte qui finance votre matelas de sécurité couvre environ ${months} mois de dépenses, pour une cible de ${target} mois\u202f: vous y êtes presque.`,
    cushionMetTitle: 'Matelas de sécurité constitué',
    cushionMet: (months, target) =>
      `Le compte qui finance votre matelas de sécurité couvre environ ${months} mois de dépenses\u202f: votre cible de ${target} mois est atteinte.`,
    cushionMetIdle: (months, target, share) =>
      `Le compte qui finance votre matelas de sécurité couvre environ ${months} mois de dépenses\u202f: votre cible de ${target} mois est atteinte, et vos liquidités représentent ${share} du patrimoine.`,
    shareTitle: 'Part de liquidités élevée',
    share: (share) =>
      `Les liquidités représentent ${share} de votre patrimoine. Une fois votre matelas de sécurité constitué, investir l'excédent le ferait travailler.`,
    months: (months) => `${months} mois`,
  },
  regularity: {
    goodTitle: 'Investissement régulier',
    good: (n) =>
      `Vous avez investi sur ${n} des 12 derniers mois. La régularité lisse le point d'entrée et le risque de mauvais timing. Comme dit l'adage, « time in the market beats timing the market ».`,
    irregularTitle: 'Investissement irrégulier',
    irregular: (n) =>
      `Vous avez investi sur ${n} des 12 derniers mois. Un versement programmé (méthode DCA) lisserait le point d'entrée et automatiserait l'effort d'épargne.`,
    noneTitle: 'Pas de versement récent',
    none: `Aucun achat investi sur les 12 derniers mois. Reprendre des versements réguliers, même modestes, accélère la capitalisation.`,
    ofMonths: (n) => `${n}/12 mois`,
  },
  crypto: {
    highTitle: 'Exposition crypto élevée',
    high: (pct) =>
      `La crypto pèse ${pct} de vos actifs. C'est un actif très volatil\u202f: assurez-vous que ce montant reste supportable en cas de forte baisse.`,
    notableTitle: 'Exposition crypto notable',
    notable: (pct) =>
      `La crypto représente ${pct} de vos actifs. Une part mesurée est cohérente, tant qu'elle correspond à votre tolérance au risque.`,
    measuredTitle: 'Exposition crypto mesurée',
    measured: (pct) =>
      `La crypto reste sous 5\u202f% de vos actifs (${pct})\u202f: une exposition satellite raisonnable.`,
  },
  tax: {
    wrapper: (type) => (type === 'pea' ? 'PEA' : 'assurance-vie'),
    matureTitle: (type) => `${type === 'pea' ? 'PEA' : 'Assurance-vie'} fiscalement mature`,
    matureExempt: (wrapper, opened, years, at, social) =>
      `Ouvert le ${opened}, votre ${wrapper} a passé le cap des ${years} ans le ${at}: les gains sont exonérés d'impôt sur le revenu au retrait (prélèvements sociaux de ${social}\u202f% toujours dus).`,
    matureReduced: (wrapper, type, opened, years, at, social, income) => {
      const head = `Ouvert le ${opened}, votre ${wrapper} a passé le cap des ${years} ans le ${at}: au retrait, les gains supportent ${social}\u202f% de prélèvements sociaux, plus `;
      return type === 'av'
        ? `${head}${income}\u202f% d'impôt sur le revenu au-delà de l'abattement annuel. Badlen ne connaît pas votre abattement et ne le déduit pas.`
        : `${head}les ${income}\u202f% d'impôt sur le revenu que vous avez saisis pour ce compte.`;
    },
    comingTitle: (type) => `${type === 'pea' ? 'PEA' : 'Assurance-vie'} : maturité fiscale à venir`,
    coming: (wrapper, opened, years, at) =>
      `Ouvert le ${opened}, votre ${wrapper} atteint le cap fiscal des ${years} ans le ${at}. Éviter tout retrait avant cette date préserve l'antériorité fiscale du plan.`,
  },
  caps: {
    reachedTitle: 'Plafond de versements atteint',
    reached: (name, paid, cap) =>
      `Vous avez déclaré ${paid} versés sur ${name}, pour un plafond de ${cap}. Vous ne pouvez plus y verser, mais le compte continue de produire\u202f: les gains et les dividendes réinvestis ne consomment pas ce plafond et s'ajoutent au-delà.`,
    nearTitle: 'Plafond de versements en vue',
    near: (name, paid, cap, left) =>
      `Vous avez déclaré ${paid} versés sur ${name}, pour un plafond de ${cap}: il reste ${left} à verser. Le plafond ne porte que sur vos versements, les gains ne le consomment pas.`,
    savingsFullTitle: 'Livret au niveau de son plafond',
    savingsFull: (name, balance, cap) =>
      `${name} affiche ${balance}, pour un plafond de versements de ${cap}. Le plafond ne limite que ce que vous versez\u202f: les intérêts s'ajoutent au-delà et produisent eux-mêmes des intérêts. Badlen connaît le solde, pas la part que vous avez versée.`,
    savingsNearTitle: 'Plafond du livret en vue',
    savingsNear: (name, balance, cap, atLeast) =>
      `${name} affiche ${balance}, pour un plafond de versements de ${cap}. Il vous reste au moins ${atLeast} à verser\u202f: le solde comprend des intérêts, qui n'ont consommé aucune part du plafond.`,
  },
  fees: {
    title: 'Coût de détention',
    detail: (amount, pct) =>
      `Vous avez payé ${amount} de frais cumulés, soit ${pct} de votre portefeuille investi. Privilégier des supports à faible TER limite ce coût sur le long terme.`,
  },
};

const EN: Copy = {
  diversification: {
    highTitle: 'High concentration',
    high: (name, pct) =>
      `${name} accounts for ${pct} of your invested lines. Even for a broad fund, a line that dominant concentrates risk (issuer, region, style). Spreading across other lines would reduce it.`,
    okTitle: 'Reasonable diversification',
    ok: (name, pct) =>
      `Your largest line (${name}) is ${pct} of your lines. That is spread out; just keep an eye on the concentration as you keep investing.`,
    goodTitle: 'Good diversification',
    good: (pct) => `No line exceeds ${pct} of your invested lines: risk is well spread.`,
  },
  liquidity: {
    lowTitle: 'Thin emergency fund',
    low: (months) =>
      `Your cash covers about ${months} months of expenses. Aiming for at least ${CUSHION_SERENE_FROM} months gives you a comfortable buffer before investing more.`,
    highTitle: 'Plenty of cash',
    high: (months, share) =>
      `Your cash covers about ${months} months of expenses (${share} of your wealth), beyond a ${CUSHION_SERENE_FROM} to ${CUSHION_SERENE_TO} month buffer.`,
    goodTitle: 'Healthy emergency fund',
    good: (months) =>
      `Your cash covers about ${months} months of expenses: a sound buffer with nothing idle.`,
    cushionShortTitle: 'Emergency fund to build',
    cushionShort: (months, target) =>
      `The account funding your emergency fund covers about ${months} months of expenses, against a ${target}-month target.`,
    cushionNearTitle: 'Emergency fund nearly there',
    cushionNear: (months, target) =>
      `The account funding your emergency fund covers about ${months} months of expenses, against a ${target}-month target: you are nearly there.`,
    cushionMetTitle: 'Emergency fund in place',
    cushionMet: (months, target) =>
      `The account funding your emergency fund covers about ${months} months of expenses: your ${target}-month target is covered.`,
    cushionMetIdle: (months, target, share) =>
      `The account funding your emergency fund covers about ${months} months of expenses: your ${target}-month target is covered, and cash is ${share} of your wealth.`,
    shareTitle: 'High share of cash',
    share: (share) =>
      `Cash is ${share} of your wealth. Once your emergency fund is set, investing the excess would put it to work.`,
    months: (months) => `${months} months`,
  },
  regularity: {
    goodTitle: 'Regular investing',
    good: (n) =>
      `You invested in ${n} of the last 12 months. Regularity smooths your entry price and the risk of poor timing: time in the market beats timing the market.`,
    irregularTitle: 'Irregular investing',
    irregular: (n) =>
      `You invested in ${n} of the last 12 months. A standing order (dollar-cost averaging) would smooth your entry price and take the effort out of saving.`,
    noneTitle: 'No recent contribution',
    none: `No invested purchase in the last 12 months. Resuming regular contributions, however small, speeds up compounding.`,
    ofMonths: (n) => `${n}/12 months`,
  },
  crypto: {
    highTitle: 'High crypto exposure',
    high: (pct) =>
      `Crypto is ${pct} of your assets. It is a highly volatile asset: make sure that amount stays bearable in a sharp fall.`,
    notableTitle: 'Notable crypto exposure',
    notable: (pct) =>
      `Crypto is ${pct} of your assets. A measured share is reasonable, as long as it matches your risk tolerance.`,
    measuredTitle: 'Measured crypto exposure',
    measured: (pct) =>
      `Crypto stays under 5\u202f% of your assets (${pct}): a sensible satellite bet.`,
  },
  tax: {
    // PEA and assurance-vie are French wrappers: `wrapper` keeps their names in the
    // sentence, while `matureTitle` translates assurance-vie.
    wrapper: (type) => (type === 'pea' ? 'PEA' : 'assurance-vie'),
    matureTitle: (type) => `${type === 'pea' ? 'PEA' : 'Life insurance'} is tax-mature`,
    matureExempt: (wrapper, opened, years, at, social) =>
      `Opened on ${opened}, your ${wrapper} passed the ${years} year mark on ${at}: gains are exempt from income tax on withdrawal (social levies of ${social}\u202f% still apply).`,
    matureReduced: (wrapper, type, opened, years, at, social, income) => {
      const head = `Opened on ${opened}, your ${wrapper} passed the ${years} year mark on ${at}: on withdrawal, gains bear ${social}\u202f% of social levies plus `;
      return type === 'av'
        ? `${head}${income}\u202f% of income tax above the annual allowance. Badlen does not know your allowance and does not deduct it.`
        : `${head}the ${income}\u202f% of income tax you entered for this account.`;
    },
    comingTitle: (type) => `${type === 'pea' ? 'PEA' : 'Life insurance'}: tax maturity ahead`,
    coming: (wrapper, opened, years, at) =>
      `Opened on ${opened}, your ${wrapper} reaches the ${years} year tax mark on ${at}. Avoiding any withdrawal before then preserves the wrapper's tax seniority.`,
  },
  caps: {
    reachedTitle: 'Payment ceiling reached',
    reached: (name, paid, cap) =>
      `You have stated ${paid} paid into ${name}, against a ceiling of ${cap}. You can pay in no more, but the account keeps earning: gains and reinvested dividends consume none of that ceiling and add up beyond it.`,
    nearTitle: 'Payment ceiling in sight',
    near: (name, paid, cap, left) =>
      `You have stated ${paid} paid into ${name}, against a ceiling of ${cap}: ${left} left to pay in. The ceiling is on your payments alone, gains do not consume it.`,
    savingsFullTitle: 'Passbook at its ceiling',
    savingsFull: (name, balance, cap) =>
      `${name} shows ${balance}, against a payment ceiling of ${cap}. The ceiling limits what you pay in and nothing else: interest is added beyond it and earns interest of its own. Badlen knows the balance, not the share of it you paid in.`,
    savingsNearTitle: 'Passbook ceiling in sight',
    savingsNear: (name, balance, cap, atLeast) =>
      `${name} shows ${balance}, against a payment ceiling of ${cap}. You have at least ${atLeast} left to pay in: the balance includes interest, which has consumed none of the ceiling.`,
  },
  fees: {
    title: 'Cost of ownership',
    detail: (amount, pct) =>
      `You have paid ${amount} in cumulative fees, ${pct} of your invested portfolio. Favouring low ongoing charges limits that cost over the long run.`,
  },
};

export const COPY: Record<Locale, Copy> = { fr: FR, en: EN };
