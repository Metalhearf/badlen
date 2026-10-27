import { useTranslation } from 'react-i18next';
import { InfoDot } from '../../components/HoverCard';
import { formatEur } from '../../lib/format';
import { Money } from '../../lib/privacy';

/**
 * Median household wealth by the age of the household's reference person, from the same
 * Insee survey the ladder above is read off: "Histoire de vie et Patrimoine" 2023-2024,
 * situation at the start of 2024, France excluding Mayotte, households in ordinary
 * housing. Source: https://www.insee.fr/fr/statistiques/8672665 (figure 3a).
 *
 * These figures are GROSS, and that is the whole difficulty with showing them. Insee
 * publishes the by-age breakdown of gross wealth only; the ladder above, and the net worth
 * this application computes, are net of debts. A household at 40 with 215 200 euros gross
 * may owe a hundred thousand of it on the home that makes up most of the figure. Put side
 * by side with a reader's net worth and left unexplained, these would read as a score the
 * reader is losing, which is exactly the wrong reading and would be a false milestone.
 *
 * So they are not milestones and they are not compared to anything. They sit in their own
 * block, headed by the word "gross" and carrying, behind their information mark, the
 * sentence that says in as many words where the rest of the page is net and why the two do
 * not compare term for term. A reference the reader can place themselves against, said
 * honestly, beats both a wrong rung and a silence.
 */
const WEALTH_BY_AGE: { key: string; gross: number }[] = [
  { key: 'under30', gross: 26100 },
  { key: 'from30', gross: 146200 },
  { key: 'from40', gross: 215200 },
  { key: 'from50', gross: 254100 },
  { key: 'from60', gross: 245000 },
  { key: 'from70', gross: 247600 },
];

/** The by-age reference, kept together with the warning that gives it its meaning. */
export function WealthByAge({ className = '' }: { className?: string }) {
  const { t } = useTranslation('analytics');
  return (
    <section className={`mt-6 border-t border-line pt-4 ${className}`}>
      {/* The warning is the longest paragraph of the page and it is read once, which is
          exactly the shape the mark is for. What cannot go behind it is the one word that
          keeps the figures from being misread, so that word moved into the heading: a
          reader who never opens the mark still sees "brut" over a page that is net, and
          the reason why, term for term, is one keystroke away. */}
      <div className="flex items-center gap-1.5">
        <h3 className="font-display text-sm tracking-tight">{t('projections.byAge.title')}</h3>
        <InfoDot
          title={t('projections.byAge.title')}
          text={`${t('projections.byAge.warning')}\n\n${t('projections.byAge.source')}`}
        />
      </div>
      {/* Six bands, in as many columns as the card has room for, and never in more rows
          than that needs. What was here was three columns capped at 768px, which on a
          1616px card put six bands in two rows that stopped a third of the way across.

          The cap was there for a real reason and it is kept, in the only place it belongs:
          each row sets its label and its amount at opposite ends, so a row that stretches
          puts them 250px apart and no eye pairs those. `minmax(13rem, 1fr)` is what says
          it, a column is never narrower than 208px, which is what a label and a
          six-figure amount need side by side, and never much wider than that either,
          since the moment there is room for one more column the browser takes it instead
          of stretching the ones it has. Measured at 1912px: 6 columns of 245px, one row.
          1280px gives 4, 900px gives 3, a phone gives one, and none of those needed a
          breakpoint to be written down. */}
      <dl className="mt-3 grid grid-cols-[repeat(auto-fit,minmax(13rem,1fr))] gap-x-6 gap-y-1.5 text-xs">
        {WEALTH_BY_AGE.map((band) => (
          <div key={band.key} className="flex items-baseline justify-between gap-3">
            <dt className="text-ink-soft">{t(`projections.byAge.${band.key}`)}</dt>
            <dd className="whitespace-nowrap tnum text-ink">
              <Money>{formatEur(band.gross, { decimals: 0 })}</Money>
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
