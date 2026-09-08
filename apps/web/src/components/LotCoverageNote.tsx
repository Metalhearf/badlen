import { useTranslation } from 'react-i18next';
import clsx from 'clsx';

/** What the money-in figures of the performance page rest on, as the API reports it. */
export interface LotCoverage {
  /** Held lines of an invested account (PEA/AV/CTO) those figures cover. */
  investedLines: number;
  /** Of those, the ones carrying at least one dated buy or sell lot. */
  linesWithLots: number;
  /** The rest: their money-in is unknown, so no flow figure can be stated. */
  linesWithoutLots: number;
  /**
   * Held lines left out of the figures entirely, because nothing quotes them: their
   * value weighs zero on that page, so their cost is left out with it.
   */
  linesWithoutPrice: number;
}

/**
 * The sentence under a card whose figures do not all come from the same place.
 *
 * Nothing in the product writes a lot: they arrive with a restored backup or with
 * the demo seed. A reader who typed their lines by hand therefore has none, and a
 * contribution read as zero turns the whole value of the portfolio into a gain.
 *
 * Two absences, and they do not cost the same thing. A book with no lot at all
 * still states what it cost, line by line, so the money-in and the gain are answered
 * off those amounts while everything that needs a date stays blank: that is the case
 * this has to name, because a derived figure sitting unannounced beside a dash invites
 * the reader to take the whole row for one measurement. A book only half covered by
 * lots is answered nothing at all, since the two sources would have to be added
 * together.
 *
 * A third absence, and the one that reaches the figures that are shown rather than the
 * ones that are not: a line nothing quotes weighs zero in the invested value, so its
 * cost is left out with it and the tile above describes the quoted lines only. Said here
 * and not left to `SeriesGapNote`, which is about the freshness of the curve's points: a
 * warning that a point is understated is not a reserve on which lines a plus-value covers,
 * and on the sequence that produced this the two notes disagreed by 10 000 euros and a
 * sign. With every line unpriced there is nothing left to count and the money-in is a
 * dash, which needs its own sentence rather than the lot one.
 *
 * In the quiet ink rather than the alarm ink: it describes what the product does
 * not know about the past, which no refresh will fix, and a permanent alarm is one
 * the reader learns to stop seeing.
 */
export function LotCoverageNote({
  coverage,
  contributionsSource,
  className,
}: {
  coverage?: LotCoverage | null;
  /** `summary.contributionsSource`: 'costBasis' is the fallback this note announces. */
  contributionsSource?: 'lots' | 'costBasis' | null;
  className?: string;
}) {
  const { t } = useTranslation('wealth');
  if (!coverage) return null;
  // The lines the figures do not reach at all, first: it says what the row above
  // describes, which has to be read before what is missing inside it.
  const unpriced =
    coverage.linesWithoutPrice >= 1
      ? coverage.investedLines === 0
        ? t('perf.lots.unpricedOnly')
        : t('perf.lots.unpriced', {
            count: coverage.linesWithoutPrice,
            total: coverage.linesWithoutPrice + coverage.investedLines,
          })
      : null;
  const lots =
    coverage.linesWithoutLots >= 1
      ? contributionsSource === 'costBasis'
        ? t('perf.lots.fromCostBasis')
        : t('perf.lots.missing', {
            count: coverage.linesWithoutLots,
            total: coverage.investedLines,
          })
      : null;
  if (!unpriced && !lots) return null;
  return (
    <p role="status" className={clsx('mt-2 text-xs text-ink-soft', className)}>
      {[unpriced, lots].filter(Boolean).join(' ')}
    </p>
  );
}
