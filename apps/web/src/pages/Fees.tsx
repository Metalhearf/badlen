import { useId, useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Bar, BarChart, Cell, Tooltip, XAxis, YAxis } from 'recharts';
import { Link } from 'react-router';
import { api } from '../lib/api';
import { AXIS, BAR_CURSOR, TOOLTIP_STYLE } from '../lib/chart';
import { categoryLabel } from '../lib/assetClasses';
import { Button, Card, EmptyState, StatTile, Loading } from '../components/ui';
import { LoadError } from '../components/LoadError';
import { InfoDot } from '../components/HoverCard';
import { RecordCard, RecordFact, RecordList } from '../components/recordList';
import { chartNumber, formatEur, formatNumber } from '../lib/format';
import { Money } from '../lib/privacy';
import { useNarrowerThan } from '../lib/useNarrowerThan';
import { ChartFrame } from '../components/ChartFrame';

interface FeesData {
  totalPaid: number;
  holdingsFees: number;
  transactionFees: number;
  investedValue: number;
  // Null when no invested line is valued: there is nothing to divide by, and a zero
  // there reads as a portfolio that costs nothing.
  pctOfInvested: number | null;
  avgTer: number | null;
  projected: { years: number; amount: number; ter: number };
  byAccount: { accountId: string; name: string; category: string; fees: number }[];
  byYear: { year: number; fees: number }[];
  funds: {
    holdingId: string;
    accountId: string;
    name: string;
    accountName: string;
    ter: number | null;
    // Null when the line has no known price: neither its value nor the annual
    // cost its TER stands for can be stated.
    value: number | null;
    annualCost: number | null;
  }[];
}

const num2 = (n: number) => formatNumber(n, { decimals: 2 });

/**
 * What the funds table needs before it is worth drawing as a table.
 *
 * Three of its four columns cannot give any width back: a 64px TER field and two
 * euro amounts, which mean nothing shortened. Measured at 390px, where the card
 * left the table 316px and it asked for 340: it drew itself 24px wider than the box
 * holding it and put "Coût annuel" half over the card's own edge. 26rem is what the
 * four columns and the card's own 20px edges take with a fund name on two lines.
 */
const FUNDS_MIN_WIDTH = 26 * 16;

export function Fees() {
  const { t } = useTranslation('fees');
  const { data, isError, isFetching, refetch } = useQuery({
    queryKey: ['fees'],
    queryFn: () => api.get<FeesData>('/fees'),
  });

  // The error is asked about before the absence of data, because with the API down
  // both are true and only one of them is worth saying: this page sat on "Chargement
  // des frais…" for as long as the reader was willing to watch it.
  if (isError && !data) return <LoadError onRetry={() => void refetch()} retrying={isFetching} />;
  if (!data) return <Loading label={t('loading')} />;

  /* Nothing declared and nothing to declare it on: no fee, no operation, no fund line
     and no invested value. Three large tiles reading 0,00 €, 0,00 % and a twenty-year
     projection of 0,00 € are three claims about a portfolio that does not exist. */
  /* Whether any euro of what was paid carries no date, to the cent: the bars hold the
     dated brokerage and the fees and taxes of the operations, the tile holds those plus
     every amount typed on a line, and only the second knows about the difference. */
  const undated = data.totalPaid - data.byYear.reduce((s, y) => s + y.fees, 0) >= 0.01;

  const blank =
    data.totalPaid === 0 &&
    data.byAccount.length === 0 &&
    data.byYear.length === 0 &&
    data.funds.length === 0 &&
    data.investedValue === 0;

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="font-display text-3xl tracking-tight">{t('title')}</h1>
        <p className="mt-1 text-sm text-ink-soft">{t('subtitle')}</p>
      </div>

      {blank && (
        <EmptyState
          title={t('blank.title')}
          help={t('blank.help')}
          action={
            <Link to="/ajouter/titres">
              <Button>{t('blank.cta')}</Button>
            </Link>
          }
          footnote={t('blank.footnote')}
        />
      )}

      {!blank && (
        <>
          <div className="grid grid-cols-3 gap-5 max-md:grid-cols-1">
            <StatTile
              card
              large
              money
              label={t('kpi.total')}
              value={formatEur(data.totalPaid)}
              sub={t('kpi.totalNote')}
              subClass="text-ink-faint"
            />
            {/* A ratio with no base is a dash and a sentence, never a zero: a reader
                holding coins and a livret has paid fees and holds no fund, and "0,00 %"
                over that portfolio says their money costs them nothing. The note under
                the figure says what the ratio is made of, because one percentage on a
                tile reads as an annual rate and this one is years of fees over the value
                of one day. */}
            <StatTile
              card
              large
              info={t('kpi.pctInfo')}
              label={t('kpi.pct')}
              value={data.pctOfInvested === null ? '—' : `${num2(data.pctOfInvested)} %`}
              sub={data.pctOfInvested === null ? t('kpi.pctNoBase') : t('kpi.pctNote')}
              subClass="text-ink-faint"
            />
            <StatTile
              card
              large
              money
              info={t('kpi.projectedInfo')}
              label={t('kpi.projected', { years: data.projected.years })}
              value={formatEur(data.projected.amount)}
              sub={
                data.avgTer != null
                  ? t('kpi.projectedNote', { ter: num2(data.projected.ter) })
                  : t('kpi.projectedNoteDefault', { ter: num2(data.projected.ter) })
              }
              subClass="text-ink-faint"
            />
          </div>

          <div className="grid grid-cols-2 gap-6 max-lg:grid-cols-1">
            <Card className="animate-rise">
              <h2 className="mb-4 font-display text-lg tracking-tight">{t('byAccount.title')}</h2>
              {data.byAccount.length === 0 ? (
                <p className="py-4 text-sm text-ink-faint">{t('byAccount.empty')}</p>
              ) : (
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-line text-xs uppercase tracking-wider text-ink-faint">
                      <th className="py-2 text-left font-medium">{t('byAccount.account')}</th>
                      <th className="py-2 text-right font-medium">{t('byAccount.fees')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.byAccount.map((a) => (
                      <tr key={a.accountId} className="border-b border-line last:border-0">
                        <td className="py-2.5">
                          <span className="font-medium">{a.name}</span>
                          <span className="ml-2 text-xs text-ink-faint">
                            {categoryLabel(a.category)}
                          </span>
                        </td>
                        <td className="py-2.5 text-right tnum text-negative">
                          <Money>{formatEur(a.fees)}</Money>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </Card>

            <Card className="animate-rise">
              <h2 className="mb-4 font-display text-lg tracking-tight">{t('byYear.title')}</h2>
              {data.byYear.length === 0 ? (
                <p className="py-4 text-sm text-ink-faint">{t('byYear.empty')}</p>
              ) : (
                <ChartFrame className="h-56" name={t('byYear.title')}>
                  <BarChart data={data.byYear} margin={{ top: 8, right: 8, left: 8, bottom: 0 }}>
                    <XAxis dataKey="year" {...AXIS} />
                    <YAxis {...AXIS} width={44} />
                    <Tooltip
                      contentStyle={TOOLTIP_STYLE}
                      formatter={(v) => formatEur(chartNumber(v))}
                      cursor={BAR_CURSOR}
                    />
                    <Bar dataKey="fees" radius={[4, 4, 0, 0]}>
                      {data.byYear.map((d) => (
                        <Cell key={d.year} fill="var(--negative)" />
                      ))}
                    </Bar>
                  </BarChart>
                </ChartFrame>
              )}
              {/* Why the bars do not add up to the figure at the top of the page, said
                  only when they do not. A fee typed on a line is a cumulative amount
                  carrying no date, so it counts in "Frais payés" and in no year; on an
                  imported portfolio that is most of what has been paid, and the reader
                  adding the bars up would otherwise find a total several times smaller
                  with nothing on the page accounting for it. The gap is stated in words
                  and never in euros: the amount is already on the tile above, and a
                  second copy of it here would be one more figure to blur. */}
              {undated && <p className="mt-3 text-xs text-ink-faint">{t('byYear.undated')}</p>}
            </Card>
          </div>

          <FundsCard funds={data.funds} />
        </>
      )}
    </div>
  );
}

/** The running costs of every fund held, and the one field a reader edits from here. */
function FundsCard({ funds }: { funds: FeesData['funds'] }) {
  const { t } = useTranslation('fees');
  // Which of the two shapes there is room for. Measured on the card, not on the
  // window: from `md` up the sidebar takes 72px or 248px of it, so what this box has
  // does not follow the viewport. The card carries no padding of its own for the same
  // reason the accounts and performance ones do not: the measurement then answers for
  // the box the table really gets, and the rows put back the 20px edges themselves.
  const { ref: cardRef, narrow } = useNarrowerThan(FUNDS_MIN_WIDTH);
  return (
    <Card className="animate-rise overflow-hidden !p-0" ref={cardRef}>
      <div className="px-5 pt-5">
        {/* The card's name and what it holds sit on one line only while there is a line
            for both. Without the wrap they each shrank into a column of their own at a
            phone's width: at 390px the three words of the title broke over three lines
            beside a subtitle broken over three of its own, and the two read as one
            block of interleaved text. Wrapping puts the subtitle underneath instead,
            and leaves every width that already had the room untouched. */}
        <div className="mb-1 flex flex-wrap items-baseline justify-between gap-x-3">
          <h2 className="font-display text-lg tracking-tight">{t('funds.title')}</h2>
          <span className="text-xs uppercase tracking-wider text-ink-faint">
            {t('funds.subtitle')}
          </span>
        </div>
        <p className="mb-4 text-xs text-ink-faint">{t('funds.hint')}</p>
      </div>
      {funds.length === 0 ? (
        <p className="px-5 pb-4 text-sm text-ink-faint">{t('funds.empty')}</p>
      ) : narrow ? (
        /* Four columns of which three are fixed put "Coût annuel" over the card's own
           edge at 390px, and an amount a reader can only half read is the one thing
           `components/recordList.tsx` exists to prevent. So the row turns on its side:
           the fund and its value share the first line, and what the other two columns
           said drops underneath, in the order they had. Both names are drawn rather
           than left to a screen reader, for the reason the annual table gives: a
           second euro figure with no word on it says nothing, and the TER is a field
           somebody types into, which owes a label whoever is reading. */
        <RecordList label={t('funds.title')}>
          {funds.map((f) => (
            <FundRow key={f.holdingId} fund={f} narrow />
          ))}
        </RecordList>
      ) : (
        /* `overflow-x-auto` clips on both axes, and the mark in the head sits 8px under
           the top of it while its tap square reaches 16px above its icon: the square came
           out 46 by 38. Eight pixels of padding inside the scroller is where the missing
           eight come from, since a scroller clips at its padding box and not at its
           content box. Under `pointer-coarse:` only, the square being drawn nowhere for a
           mouse. The annual table on /performance carries the same line for the same
           reason. */
        <div className="overflow-x-auto pointer-coarse:pt-2">
          <table className="w-full min-w-[26rem] text-sm">
            <thead>
              <tr className="border-b border-line text-xs uppercase tracking-wider text-ink-faint">
                <th className="py-2 pl-5 text-left font-medium">{t('funds.name')}</th>
                <th className="py-2 text-right font-medium">{t('funds.value')}</th>
                <th className="py-2 text-right font-medium">
                  <span className="inline-flex items-center gap-1">
                    {t('funds.terCol')}
                    <InfoDot text={t('funds.terInfo')} title={t('funds.terCol')} align="right" />
                  </span>
                </th>
                <th className="py-2 pr-5 text-right font-medium">{t('funds.annualCost')}</th>
              </tr>
            </thead>
            <tbody>
              {funds.map((f) => (
                <FundRow key={f.holdingId} fund={f} narrow={false} />
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="px-5 pb-5 pt-4 text-xs text-ink-faint">{t('note')}</p>
    </Card>
  );
}

function FundRow({ fund, narrow }: { fund: FeesData['funds'][number]; narrow: boolean }) {
  const { t } = useTranslation('fees');
  const qc = useQueryClient();
  const terId = useId();
  const [ter, setTer] = useState(fund.ter != null ? String(fund.ter) : '');
  const mut = useMutation({
    // The line's own route, the one that repairs any of its fields.
    mutationFn: (value: string | null) =>
      api.patch(`/accounts/${fund.accountId}/holdings/${fund.holdingId}`, { ter: value }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['fees'] }),
  });
  const commit = () => {
    const raw = ter.trim().replace(',', '.');
    // The shape the API accepts: a percentage from 0 to 100, four decimals. Sent as the
    // string that was typed, so the value that lands in the column is the one read here.
    if (raw !== '' && !/^(100(\.0{1,4})?|\d{1,2}(\.\d{1,4})?)$/.test(raw)) return;
    const next = raw === '' ? null : raw;
    if (next === (fund.ter != null ? String(fund.ter) : null)) return;
    mut.mutate(next);
  };
  const value = fund.value !== null ? <Money>{formatEur(fund.value)}</Money> : '—';
  const annualCost = fund.annualCost != null ? <Money>{formatEur(fund.annualCost)}</Money> : '—';
  // One field, drawn in both shapes. Named by the column head where there is one and by
  // the word beside it where there is not, so it is never the unlabelled box it was.
  const terField = (
    <input
      id={terId}
      value={ter}
      onChange={(e) => setTer(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
      inputMode="decimal"
      aria-label={narrow ? undefined : t('funds.terCol')}
      placeholder={t('funds.terPlaceholder')}
      className="w-16 rounded-[var(--radius-sm)] border border-line-strong bg-surface px-2 py-1 text-right text-sm tnum text-ink pointer-coarse:min-h-11"
    />
  );

  if (narrow) {
    return (
      <RecordCard
        title={<span className="text-sm font-medium">{fund.name}</span>}
        amount={
          <RecordFact label={t('funds.value')} className="tnum text-sm font-medium">
            {value}
          </RecordFact>
        }
        meta={
          <>
            <span>{fund.accountName}</span>
            <span className="tnum text-ink-soft">
              {t('funds.annualCost')} {annualCost}
            </span>
          </>
        }
      >
        <div className="mt-2 flex items-center gap-2">
          <label htmlFor={terId} className="text-xs text-ink-faint">
            {t('funds.terCol')}
          </label>
          {terField}
          <InfoDot text={t('funds.terInfo')} title={t('funds.terCol')} />
        </div>
      </RecordCard>
    );
  }

  return (
    <tr className="border-b border-line last:border-0">
      <td className="py-2.5 pl-5">
        <span className="font-medium">{fund.name}</span>
        <span className="ml-2 text-xs text-ink-faint">{fund.accountName}</span>
      </td>
      <td className="py-2.5 text-right tnum">{value}</td>
      <td className="py-2.5 text-right">{terField}</td>
      <td className="py-2.5 pr-5 text-right tnum text-ink-soft">{annualCost}</td>
    </tr>
  );
}
