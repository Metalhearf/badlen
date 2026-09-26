import { useTranslation } from 'react-i18next';
import clsx from 'clsx';
import { InfoDot } from './HoverCard';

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
 * Two absences, and they do not cost the same thing. A book with no lot at all still
 * states what it cost line by line, so the money-in and the gain are answered off those
 * amounts while everything needing a date stays blank -- a derived figure sitting
 * unannounced beside a dash invites the reader to take the whole row for one measurement.
 * A book only half covered by lots is answered nothing at all, since the two sources would
 * have to be added together.
 *
 * A third absence reaches the figures that *are* shown: a line nothing quotes weighs zero
 * in the invested value, so its cost is left out with it and the tile above describes the
 * quoted lines only. Said here and not left to `SeriesGapNote`, which is about the
 * freshness of the curve's points and not about which lines a plus-value covers.
 *
 * In the quiet ink rather than the alarm ink: it describes what the product does not know
 * about the past, which no refresh will fix, and a permanent alarm is one the reader
 * learns to stop seeing.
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
  // What is missing stays on screen; why the figures stay blank rather than read zero is
  // behind the mark, where it costs no line and is one keystroke away.
  const why = [
    unpriced ? t('perf.lots.unpricedWhy') : null,
    lots ? t('perf.lots.missingWhy') : null,
  ]
    .filter(Boolean)
    .join('\n\n');
  return (
    <p
      role="status"
      className={clsx('mt-2 flex items-baseline gap-1 text-xs text-ink-soft', className)}
    >
      {[unpriced, lots].filter(Boolean).join(' ')}
      <InfoDot text={why} />
    </p>
  );
}
