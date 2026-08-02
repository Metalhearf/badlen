import { useTranslation } from 'react-i18next';
import clsx from 'clsx';

/** What the money-in figures of the performance page rest on, as the API reports it. */
export interface LotCoverage {
  /** Held lines in an invested account (PEA/AV/CTO). */
  investedLines: number;
  /** Of those, the ones carrying at least one dated buy or sell lot. */
  linesWithLots: number;
  /** The rest: their money-in is unknown, so no flow figure can be stated. */
  linesWithoutLots: number;
}

/**
 * The sentence under a card whose figures do not all come from the same place.
 *
 * Nothing in the product writes a lot: they arrive with a restored backup or with
 * the demo seed. A reader who typed their lines by hand therefore has none, and a
 * contribution read as zero turns the whole value of the portfolio into a gain.
 *
 * Two absences, and they no longer cost the same thing. A book with no lot at all
 * still states what it cost, line by line, so the money-in and the gain are answered
 * off those amounts while everything that needs a date stays blank: that is the case
 * this has to name, because a derived figure sitting unannounced beside a dash invites
 * the reader to take the whole row for one measurement. A book only half covered by
 * lots is answered nothing at all, since the two sources would have to be added
 * together.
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
  if (!coverage || coverage.linesWithoutLots < 1) return null;
  return (
    <p role="status" className={clsx('mt-2 text-xs text-ink-soft', className)}>
      {contributionsSource === 'costBasis'
        ? t('perf.lots.fromCostBasis')
        : t('perf.lots.missing', {
            count: coverage.linesWithoutLots,
            total: coverage.investedLines,
          })}
    </p>
  );
}
