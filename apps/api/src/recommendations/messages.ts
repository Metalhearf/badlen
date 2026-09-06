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
    // The same three verdicts once the reader has stated a cushion: the figure is then
    // the one their own accounts cover, so the sentence names the cushion rather than
    // their liquidities at large. Two subjects, and never two figures for one subject.
    cushionLow: (months: string) => string;
    cushionHigh: (months: string, share: string) => string;
    cushionGood: (months: string) => string;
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
    mature: (wrapper: string, opened: string, years: number, at: string, social: string) => string;
    comingTitle: (type: 'pea' | 'av') => string;
    coming: (wrapper: string, opened: string, years: number, at: string) => string;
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
      `${name} pèse ${pct} de vos positions investies. Même s'il s'agit d'un fonds large, une ligne aussi dominante concentre le risque (émetteur, zone, style). Diversifier sur d'autres supports le réduirait.`,
    okTitle: 'Diversification correcte',
    ok: (name, pct) =>
      `Votre plus grosse ligne (${name}) représente ${pct} des positions. C'est réparti, gardez simplement un oeil sur cette concentration au fil des versements.`,
    goodTitle: 'Bonne diversification',
    good: (pct) =>
      `Aucune ligne ne dépasse ${pct} de vos positions investies: le risque est bien réparti.`,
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
      `Vos liquidités couvrent environ ${months} mois de dépenses: une réserve saine sans excès dormant.`,
    cushionLow: (months) =>
      `Le compte qui finance votre matelas de sécurité couvre environ ${months} mois de dépenses. Viser au moins ${CUSHION_SERENE_FROM} mois offre une réserve confortable avant d'investir davantage.`,
    cushionHigh: (months, share) =>
      `Le compte qui finance votre matelas de sécurité couvre environ ${months} mois de dépenses, au-delà d'un matelas de ${CUSHION_SERENE_FROM} à ${CUSHION_SERENE_TO} mois, et vos liquidités représentent ${share} du patrimoine.`,
    cushionGood: (months) =>
      `Le compte qui finance votre matelas de sécurité couvre environ ${months} mois de dépenses: une réserve saine sans excès dormant.`,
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
      `La crypto pèse ${pct} de vos actifs. C'est un actif très volatil: assurez-vous que ce montant reste supportable en cas de forte baisse.`,
    notableTitle: 'Exposition crypto notable',
    notable: (pct) =>
      `La crypto représente ${pct} de vos actifs. Une part mesurée est cohérente, tant qu'elle correspond à votre tolérance au risque.`,
    measuredTitle: 'Exposition crypto mesurée',
    measured: (pct) =>
      `La crypto reste sous 5 % de vos actifs (${pct}): une exposition satellite raisonnable.`,
  },
  tax: {
    wrapper: (type) => (type === 'pea' ? 'PEA' : 'assurance-vie'),
    matureTitle: (type) => `${type === 'pea' ? 'PEA' : 'Assurance-vie'} fiscalement mature`,
    mature: (wrapper, opened, years, at, social) =>
      `Ouvert le ${opened}, votre ${wrapper} a passé le cap des ${years} ans le ${at}: les gains sont exonérés d'impôt sur le revenu au retrait (prélèvements sociaux de ${social} % toujours dus).`,
    comingTitle: (type) => `${type === 'pea' ? 'PEA' : 'Assurance-vie'} : maturité fiscale à venir`,
    coming: (wrapper, opened, years, at) =>
      `Ouvert le ${opened}, votre ${wrapper} atteint le cap fiscal des ${years} ans le ${at}. Éviter tout retrait avant cette date préserve l'antériorité fiscale du plan.`,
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
      `${name} accounts for ${pct} of your invested positions. Even for a broad fund, a line that dominant concentrates risk (issuer, region, style). Spreading across other holdings would reduce it.`,
    okTitle: 'Reasonable diversification',
    ok: (name, pct) =>
      `Your largest line (${name}) is ${pct} of your positions. That is spread out; just keep an eye on the concentration as you keep investing.`,
    goodTitle: 'Good diversification',
    good: (pct) => `No line exceeds ${pct} of your invested positions: risk is well spread.`,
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
    cushionLow: (months) =>
      `The account funding your emergency fund covers about ${months} months of expenses. Aiming for at least ${CUSHION_SERENE_FROM} months gives you a comfortable buffer before investing more.`,
    cushionHigh: (months, share) =>
      `The account funding your emergency fund covers about ${months} months of expenses, beyond a ${CUSHION_SERENE_FROM} to ${CUSHION_SERENE_TO} month buffer, and cash is ${share} of your wealth.`,
    cushionGood: (months) =>
      `The account funding your emergency fund covers about ${months} months of expenses: a sound buffer with nothing idle.`,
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
    measured: (pct) => `Crypto stays under 5 % of your assets (${pct}): a sensible satellite bet.`,
  },
  tax: {
    // PEA and assurance-vie are French wrappers; their names are not translated,
    // only the sentence around them.
    wrapper: (type) => (type === 'pea' ? 'PEA' : 'assurance-vie'),
    matureTitle: (type) => `${type === 'pea' ? 'PEA' : 'Life insurance'} is tax-mature`,
    mature: (wrapper, opened, years, at, social) =>
      `Opened on ${opened}, your ${wrapper} passed the ${years} year mark on ${at}: gains are exempt from income tax on withdrawal (social levies of ${social} % still apply).`,
    comingTitle: (type) => `${type === 'pea' ? 'PEA' : 'Life insurance'}: tax maturity ahead`,
    coming: (wrapper, opened, years, at) =>
      `Opened on ${opened}, your ${wrapper} reaches the ${years} year tax mark on ${at}. Avoiding any withdrawal before then preserves the wrapper's tax seniority.`,
  },
  fees: {
    title: 'Cost of ownership',
    detail: (amount, pct) =>
      `You have paid ${amount} in cumulative fees, ${pct} of your invested portfolio. Favouring low ongoing charges limits that cost over the long run.`,
  },
};

export const COPY: Record<Locale, Copy> = { fr: FR, en: EN };
