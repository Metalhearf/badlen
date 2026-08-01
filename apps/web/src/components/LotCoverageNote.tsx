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
 * The sentence beside figures that could not be computed because the dated lots
 * are missing.
 *
 * Nothing in the product writes a lot: they arrive with a restored backup or with
 * the demo seed. A reader who typed their lines by hand therefore has none, and a
 * contribution read as zero turns the whole value of the portfolio into a gain.
 * The figures are answered blank instead, and this says why.
 *
 * In the quiet ink rather than the alarm ink: it describes what the product does
 * not know about the past, which no refresh will fix, and a permanent alarm is one
 * the reader learns to stop seeing.
 */
export function LotCoverageNote({
  coverage,
  className,
}: {
  coverage?: LotCoverage | null;
  className?: string;
}) {
  const { t } = useTranslation('wealth');
  if (!coverage || coverage.linesWithoutLots < 1) return null;
  return (
    <p role="status" className={clsx('mt-2 text-xs text-ink-soft', className)}>
      {t('perf.lots.missing', {
        count: coverage.linesWithoutLots,
        total: coverage.investedLines,
      })}
    </p>
  );
}
