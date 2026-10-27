import {
  DEFAULT_TAX_RATES,
  HCSF_MAX_DEBT_RATIO_PCT,
  IFI_THRESHOLD_EUR,
  LIFE_INSURANCE_ALLOWANCE_EUR,
  LIFE_INSURANCE_DEATH_ALLOWANCE_EUR,
  LIFE_INSURANCE_REDUCED_RATE_PREMIUMS_EUR,
  PEA_CONTRIBUTION_CAP_EUR,
  SAVINGS_CONTRIBUTION_CAP_EUR,
  TAX_RATES_YEAR,
  defaultTaxRates,
  formatNumber,
  taxRateOnGains,
  type Locale,
} from '@badlen/shared';

const FLAT_TAX = taxRateOnGains(DEFAULT_TAX_RATES, false);
const LIVRET_A = SAVINGS_CONTRIBUTION_CAP_EUR.livret_a!;
const LDDS = SAVINGS_CONTRIBUTION_CAP_EUR.ldds!;
const LIFE = defaultTaxRates('av');

/**
 * The figures the course states that a law or a decree sets, for `TAX_RATES_YEAR`, each
 * read from the shared table the simulators compute with. The lessons cite them as
 * `{{fig.key}}`, so a December finance law is one edit there and never a search through
 * every lesson in two languages; `yearFigures.test.ts` refuses a copy left in the text.
 */
export const YEAR_FIGURES = {
  flatTax: { kind: 'pct', value: FLAT_TAX },
  flatTaxIncome: { kind: 'pct', value: DEFAULT_TAX_RATES.incomePct },
  socialLevies: { kind: 'pct', value: DEFAULT_TAX_RATES.socialPct },
  socialLeviesReduced: { kind: 'pct', value: LIFE.socialPct },
  flatTaxKeep: { kind: 'ratio', value: 1 - FLAT_TAX / 100 },
  livretA: { kind: 'eur', value: LIVRET_A },
  ldds: { kind: 'eur', value: LDDS },
  regulatedTotal: { kind: 'eur', value: LIVRET_A + LDDS },
  peaCap: { kind: 'eur', value: PEA_CONTRIBUTION_CAP_EUR },
  lifeAllowance: { kind: 'eur', value: LIFE_INSURANCE_ALLOWANCE_EUR.single },
  lifeAllowanceCouple: { kind: 'eur', value: LIFE_INSURANCE_ALLOWANCE_EUR.couple },
  lifeMatured: { kind: 'pct', value: LIFE.maturedIncomePct },
  lifeReducedRatePremiums: { kind: 'eur', value: LIFE_INSURANCE_REDUCED_RATE_PREMIUMS_EUR },
  lifeDeathAllowance: { kind: 'eur', value: LIFE_INSURANCE_DEATH_ALLOWANCE_EUR },
  ifiThreshold: { kind: 'eur', value: IFI_THRESHOLD_EUR },
  debtRatio: { kind: 'pct', value: HCSF_MAX_DEBT_RATIO_PCT },
} satisfies Record<string, { kind: 'pct' | 'eur' | 'ratio'; value: number }>;
export type YearFigure = keyof typeof YEAR_FIGURES;

const NNBSP = ' ';

/**
 * A figure as the course prose prints it: a thin space before the unit in French, the
 * unit stuck to the number in English, as the text around it is written.
 */
export function formatFigure(key: YearFigure, locale: Locale): string {
  const { kind, value } = YEAR_FIGURES[key];
  if (kind === 'ratio') return formatNumber(value, { decimals: 3, locale });
  const n = formatNumber(value, { maxDecimals: kind === 'pct' ? 1 : 0, locale });
  if (kind === 'pct') return locale === 'fr' ? `${n}${NNBSP}%` : `${n}%`;
  return locale === 'fr' ? `${n}${NNBSP}€` : `€${n}`;
}

/** Every figure for `{{fig.key}}`, and the year they are those of for `{{fig.year}}`. */
export function yearFigureValues(locale: Locale): Record<YearFigure | 'year', string> {
  const keys = Object.keys(YEAR_FIGURES) as YearFigure[];
  return {
    ...(Object.fromEntries(keys.map((k) => [k, formatFigure(k, locale)])) as Record<
      YearFigure,
      string
    >),
    year: String(TAX_RATES_YEAR),
  };
}

/** The figures a piece of course text cites, in table order. */
export function citedFigures(text: string): YearFigure[] {
  return (Object.keys(YEAR_FIGURES) as YearFigure[]).filter((k) => text.includes(`{{fig.${k}}}`));
}
