import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { clsx } from 'clsx';
import { Button, Card, SectionTitle } from '../../components/ui';
import { InfoDot } from '../../components/HoverCard';
import { RecordCard, RecordFact, RecordList } from '../../components/recordList';
import { formatEur, signClass } from '../../lib/format';
import { Money } from '../../lib/privacy';
import { perfPctSigned, type PerformanceAnnual } from '../../lib/portfolioPerformance';
import { useNarrowerThan } from '../../lib/useNarrowerThan';

/**
 * The width under which the annual summary of this page stops being a table, measured on
 * the box the table sits in and never on the window, for the reason the hook's own comment
 * gives.
 *
 * Six columns wide since the year's whole move joined the two drivers it is made of. The
 * box is 984px at a 1280px window, so the table still has room there and the list takes
 * over one step below.
 */
const ANNUAL_MIN_WIDTH = 54 * 16;

/** How many years the narrow list shows before it offers the older ones. */
const RECENT_YEARS = 3;

/**
 * The share of the opening value the year's whole move is.
 *
 * The move itself is the closing value minus the opening one, written where it is drawn,
 * and never the two drivers added up: those two are null together when the dated lots do
 * not cover the invested lines, and what the net worth did that year is known all the same.
 *
 * It is the quantity the calendar above totals in its euro mode, to the cent on all
 * seventeen years of the demonstration account: that card adds up month-over-month moves
 * of the net worth, which is this same distance walked month by month. Its other mode is a
 * chained return excluding contributions, which is the market column here and not this one.
 */
function annualTotalShare(a: PerformanceAnnual): number | null {
  return a.start > 0 ? ((a.end - a.start) / a.start) * 100 : null;
}

export function AnnualTableCard({ annual, note }: { annual: PerformanceAnnual[]; note: string }) {
  const { t } = useTranslation('analytics');
  const currentYear = new Date().getFullYear();
  const { ref: cardRef, narrow } = useNarrowerThan(ANNUAL_MIN_WIDTH);
  // A phone shows the last few years and offers the rest: seventeen records were a page each.
  const [allYears, setAllYears] = useState(false);
  const newestFirst = [...annual].reverse();
  const older = newestFirst.slice(RECENT_YEARS);
  return (
    <Card className="animate-rise overflow-hidden !p-0" ref={cardRef}>
      <div className="border-b border-line px-5 py-4">
        <SectionTitle
          title={t('evolution.annual.title')}
          /* The perimeter sentence the API hands over is already printed under the tiles
             at the top of this page; here it is the same words a second time, so it
             joins the method behind the mark instead. */
          info={[t('evolution.annual.info'), note].filter(Boolean).join('\n\n')}
        />
      </div>
      {narrow ? (
        /* Six columns of euros in 342px put the last three off the card. As a record the
           year and the closing value share the first line, and the columns that followed
           drop underneath in the order they had.
           Their names are drawn rather than hidden behind a screen-reader label, which is
           where this list departs from the accounts and positions ones: "Début" and "Gain
           marché" are not read off the figure the way a price or a quantity is, and two
           signed euro amounts side by side with no name on them say nothing at all. The
           marks that explain what the columns mean come along for the same reason. */
        <>
          <RecordList label={t('evolution.annual.title')}>
            {(allYears ? newestFirst : newestFirst.slice(0, RECENT_YEARS)).map((a) => (
              <RecordCard
                key={a.year}
                title={
                  <span className="text-sm font-medium">
                    {a.year}
                    {a.year === currentYear && <span className="text-ink-faint">&nbsp;*</span>}
                  </span>
                }
                amount={
                  <RecordFact
                    label={t('evolution.annual.col.end')}
                    className="tnum text-sm font-medium"
                  >
                    <Money>{formatEur(a.end)}</Money>
                  </RecordFact>
                }
                meta={
                  <span className="tnum">
                    {t('evolution.annual.col.start')} <Money>{formatEur(a.start)}</Money>
                  </span>
                }
              >
                {/* The rhythm the record's own meta line already sets, `mt-1` over a
                  `0.5` gap, rather than a wider one of this card's own: lines of the
                  same size read as one block when the steps between them are equal,
                  and the wider step made the record 111px where 107 says the same. */}
                <div className="mt-1 space-y-0.5 text-xs">
                  <AnnualRecordLine
                    label={t('evolution.annual.col.gain')}
                    info={t('evolution.annual.col.gainInfo')}
                    amount={a.gainEur}
                    pct={a.perfPct}
                  />
                  <AnnualRecordLine
                    label={t('evolution.annual.col.netContributions')}
                    info={t('evolution.annual.col.netContributionsInfo')}
                    amount={a.apports}
                    pct={a.apports !== null && a.start > 0 ? (a.apports / a.start) * 100 : null}
                  />
                  {/* Under a rule, the way a table draws a total: three signed lines of the
                    same weight would read as three drivers of the year. */}
                  <div className="border-t border-line pt-0.5">
                    <AnnualRecordLine
                      label={t('evolution.annual.col.total')}
                      info={t('evolution.annual.col.totalInfo')}
                      amount={a.end - a.start}
                      pct={annualTotalShare(a)}
                      strong
                    />
                  </div>
                </div>
              </RecordCard>
            ))}
          </RecordList>
          {!allYears && older.length > 0 && (
            <div className="border-t border-line px-5 py-3">
              <Button variant="outline" size="sm" onClick={() => setAllYears(true)}>
                {t('evolution.annual.showOlder', {
                  from: older[older.length - 1]!.year,
                  to: older[0]!.year,
                })}
              </Button>
            </div>
          )}
        </>
      ) : (
        /* `overflow-x-auto` clips on both axes, and the two marks in the head sit close
           enough to the top of it that their tap squares were cut to 43px tall: four
           pixels of padding inside the scroller is where the missing three come from,
           since a scroller clips at its padding box and not at its content box. Under
           `pointer-coarse:` only, the squares being drawn nowhere for a mouse. */
        <div className="overflow-x-auto pointer-coarse:pt-1">
          <table className="w-full min-w-[54rem] text-sm">
            <thead>
              <tr className="border-b border-line text-xs uppercase tracking-wider text-ink-faint">
                <th className="py-3 pl-5 text-left font-medium">
                  {t('evolution.annual.col.year')}
                </th>
                <th className="py-3 text-right font-medium">{t('evolution.annual.col.start')}</th>
                <th className="py-3 text-right font-medium">{t('evolution.annual.col.end')}</th>
                <th className="py-3 text-right font-medium">
                  <span className="inline-flex items-center gap-1">
                    {t('evolution.annual.col.gain')}
                    <InfoDot
                      text={t('evolution.annual.col.gainInfo')}
                      title={t('evolution.annual.col.gain')}
                      align="right"
                    />
                  </span>
                </th>
                <th className="py-3 text-right font-medium">
                  <span className="inline-flex items-center gap-1">
                    {t('evolution.annual.col.netContributions')}
                    <InfoDot
                      text={t('evolution.annual.col.netContributionsInfo')}
                      title={t('evolution.annual.col.netContributions')}
                      align="right"
                    />
                  </span>
                </th>
                <th className="py-3 pr-5 text-right font-medium">
                  <span className="inline-flex items-center gap-1">
                    {t('evolution.annual.col.total')}
                    <InfoDot
                      text={t('evolution.annual.col.totalInfo')}
                      title={t('evolution.annual.col.total')}
                      align="right"
                    />
                  </span>
                </th>
              </tr>
            </thead>
            <tbody>
              {annual.map((a) => (
                <tr key={a.year} className="border-b border-line last:border-0 hover:bg-surface-2">
                  <td className="py-3 pl-5 font-medium">
                    {a.year}
                    {a.year === currentYear && <span className="text-ink-faint">&nbsp;*</span>}
                  </td>
                  <td className="py-3 text-right tnum text-ink-soft">
                    <Money>{formatEur(a.start)}</Money>
                  </td>
                  <td className="py-3 text-right tnum text-ink-soft">
                    <Money>{formatEur(a.end)}</Money>
                  </td>
                  <td
                    className={clsx(
                      'py-3 text-right tnum',
                      a.gainEur === null ? 'text-ink-soft' : signClass(a.gainEur),
                    )}
                  >
                    {/* A dash, not a zero: without the dated lots the year's rise
                      cannot be split between the market and what was paid in. */}
                    {a.gainEur === null ? '—' : <Money>{formatEur(a.gainEur)}</Money>}
                    {/* No opacity: the sign colours are tuned to 4.5:1 exactly in
                      every skin, so an 80% fade drops them under it. These two
                      cells were 42 of the contrast nodes on this page. */}
                    <AnnualShare pct={a.perfPct} />
                  </td>
                  <td
                    className={clsx(
                      'py-3 text-right tnum',
                      a.apports === null ? 'text-ink-soft' : signClass(a.apports),
                    )}
                  >
                    {a.apports === null ? '—' : <Money>{formatEur(a.apports)}</Money>}
                    <AnnualShare
                      pct={a.apports !== null && a.start > 0 ? (a.apports / a.start) * 100 : null}
                    />
                  </td>
                  {/* The only signed cell of the row that is never a dash, and the heavier
                      of the three: it is what the two before it add up to. */}
                  <td
                    className={clsx(
                      'py-3 pr-5 text-right tnum font-medium',
                      signClass(a.end - a.start),
                    )}
                  >
                    <Money>{formatEur(a.end - a.start)}</Money>
                    <AnnualShare pct={annualTotalShare(a)} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {/* Two sentences with nothing to do with each other, so two paragraphs: the reading
          rule holds for every year, the mark is only about the one under way. Under a
          single asterisk, the formula read as a footnote to that partial year alone. */}
      <div className="border-t border-line px-5 py-3 text-xs text-ink-faint">
        <p>{t('evolution.annual.note')}</p>
        {annual.some((a) => a.year === currentYear) && (
          <p className="mt-1">{t('evolution.annual.noteCurrent')}</p>
        )}
      </div>
    </Card>
  );
}

/**
 * The share of the opening value one of the two signed amounts is, beside that amount
 * rather than under it.
 *
 * Under it costs the card a third of its height: a row is 58.5px at 1280 against the
 * 44.5px of the movements table, which carries the same `py-3` cells and the same
 * `text-sm`. The padding is never the difference; the second line is. Sixteen years at
 * 58.5px is a screen and a half, and a yearly summary is read by running an eye down one
 * column.
 *
 * The card's own phone form already writes the pair on one line (`AnnualRecordLine`), so
 * this is the table catching up with it rather than a new idea.
 *
 * `min-w-16` and not a plain gap: the percentages take a fixed slot at the right of the
 * cell, so the euro amounts still end on a common edge and stay a column to scan. It is a
 * floor and not a width, so an outsized share (a year opening near zero) pushes the
 * amount left instead of being clipped.
 */
function AnnualShare({ pct }: { pct: number | null }) {
  return (
    <span className="ml-2 inline-block min-w-16 text-right text-xs">{perfPctSigned(pct)}</span>
  );
}

/**
 * One of the two signed columns of the annual table, as a line of a record: its name,
 * its amount, and the share of the opening value that amount is.
 *
 * A dash and not a zero when it is null, for the reason the table's own cell gives:
 * without the dated lots the year's rise cannot be split between the market and what
 * was paid in, and saying zero would be a claim about neither.
 */
function AnnualRecordLine({
  label,
  info,
  amount,
  pct,
  strong,
}: {
  label: string;
  info: string;
  amount: number | null;
  pct: number | null;
  strong?: boolean;
}) {
  return (
    /* The floor is on the line and not on the mark: `InfoDot` already carries its own 46
       square of tap, and two of these lines sitting 22px apart put the second mark's
       square over the first one's right-hand half, where it takes the tap for it. The
       mark measures 28px wide there, on the phone, once per year of the record. Two marks
       cannot both have 46px of tap in 36px of column; the space has to exist first.
       Under `pointer-coarse:` only, so a mouse reads the same four lines,
       and `items-center` with it so the line sits in the middle of the room it gained
       rather than at the top of it. */
    <div className="flex items-baseline justify-between gap-3 pointer-coarse:min-h-9 pointer-coarse:items-center">
      <span className="inline-flex min-w-0 items-center gap-1 text-ink-faint">
        <span className="break-words">{label}</span>
        <InfoDot text={info} title={label} />
      </span>
      <span
        className={clsx(
          'shrink-0 whitespace-nowrap text-right tnum',
          strong && 'font-medium',
          amount === null ? 'text-ink-soft' : signClass(amount),
        )}
      >
        {amount === null ? '—' : <Money>{formatEur(amount)}</Money>}
        <span className="ml-1.5">{perfPctSigned(pct)}</span>
      </span>
    </div>
  );
}
