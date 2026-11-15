import { useId, useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Bar, BarChart, Tooltip, XAxis, YAxis } from 'recharts';
import { Link } from 'react-router';
import { amountRatio, apportionPercents, sumAmounts } from '@badlen/shared';
import { api } from '../lib/api';
import { qk } from '../lib/queryKeys';
import { AXIS, BAR_CURSOR, eurAxis, eurTooltip } from '../lib/chart';
import { categoryLabel } from '../lib/assetClasses';
import {
  Button,
  Card,
  EmptyState,
  SectionTitle,
  Select,
  StatTile,
  Loading,
} from '../components/ui';
import { LoadError } from '../components/LoadError';
import { InfoDot } from '../components/HoverCard';
import { RecordCard, RecordFact, RecordList } from '../components/recordList';
import { activeLocale, formatEstimate, formatEur, formatNumber, pctSign } from '../lib/format';
import { Money, MoneyText, usePrivacyFormat } from '../lib/privacy';
import { useNarrowerThan } from '../lib/useNarrowerThan';
import { ChartFrame } from '../components/ChartFrame';
import { ChartTooltip } from '../components/ChartTooltip';
import { decimalInput, decimalText } from '../lib/decimal';
import { composing } from '../lib/ime';
import { seriesData } from '../lib/chartData';

interface FeesData {
  totalPaid: number;
  holdingsFees: number;
  transactionFees: number;
  investedValue: number;
  // Null when nothing invested is valued: zero would read as costing nothing.
  pctOfInvested: number | null;
  avgTer: number | null;
  // Funds' charges plus declared platform fees; the parts name what the total is made of.
  projected: {
    years: number;
    amount: number;
    ter: number;
    terAmount: number;
    platformAmount: number;
  };
  byAccount: { accountId: string; name: string; category: string; fees: number }[];
  byYear: { year: number; fees: number }[];
  funds: {
    holdingId: string;
    accountId: string;
    name: string;
    accountName: string;
    ter: number | null;
    value: number | null;
    annualCost: number | null;
  }[];
  // Null, never zero, on an account the reader said nothing about.
  platform: {
    accounts: {
      accountId: string;
      name: string;
      category: string;
      archived: boolean;
      // EUR per year; when declared as `annualPct`, that rate of the account's value.
      annual: number | null;
      annualPct: number | null;
    }[];
    undeclared: number;
    openAccounts: number;
    annual: number | null;
  };
}

const num2 = (n: number) => formatNumber(n, { decimals: 2 });

/** Three of the four columns cannot shrink: a TER field and two amounts. */
const FUNDS_MIN_WIDTH = 26 * 16;

/**
 * Figure columns claim their share so wide-card slack is spread, not piled on the name.
 * Only from 66rem of card: below it, a percentage width makes the rows wrap taller.
 */
const FUNDS_FIGURE_COL = '@[66rem]:w-[22%]';

/** `POSITIVE_AMOUNT` on the API side; no plausible range exists for a platform's fee. */
const PLATFORM_AMOUNT = /^\d{1,36}(\.\d{1,2})?$/;
/** And as a rate of the account's value: `PERCENT` on the API's side. */
const PLATFORM_PERCENT = /^(100(\.0{1,4})?|\d{1,2}(\.\d{1,4})?)$/;

export function Fees() {
  const { t } = useTranslation('fees');
  const pf = usePrivacyFormat();
  const { data, isError, isFetching, refetch } = useQuery({
    queryKey: qk.fees(),
    queryFn: () => api.get<FeesData>('/fees'),
  });

  // The error first: with the API down there is no data either.
  if (isError && !data) return <LoadError onRetry={() => void refetch()} retrying={isFetching} />;
  if (!data) return <Loading label={t('loading')} />;

  /* Whether fees typed on lines, which carry no date, leave the bars short of the total. */
  const undated = data.totalPaid - data.byYear.reduce((s, y) => s + y.fees, 0) >= 0.01;

  /* Declared platform fees alone are something to show. */
  const blank =
    data.totalPaid === 0 &&
    data.byAccount.length === 0 &&
    data.byYear.length === 0 &&
    data.funds.length === 0 &&
    data.investedValue === 0 &&
    data.platform.annual === null;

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
            {/* A ratio with no base is a dash, never 0 %. */}
            <StatTile
              card
              large
              info={t('kpi.pctInfo')}
              label={t('kpi.pct')}
              value={data.pctOfInvested === null ? '—' : `${num2(data.pctOfInvested)}${pctSign()}`}
              sub={data.pctOfInvested === null ? t('kpi.pctNoBase') : t('kpi.pctNote')}
              subClass="text-ink-faint"
            />
            <StatTile
              card
              large
              money
              info={[
                t('kpi.projectedInfo'),
                data.projected.platformAmount > 0 ? t('kpi.projectedPlatform') : null,
                data.platform.undeclared > 0
                  ? t('kpi.projectedFloor', {
                      count: data.platform.undeclared,
                      total: data.platform.openAccounts,
                    })
                  : null,
              ]
                .filter((line) => line !== null)
                .join('\n\n')}
              label={t('kpi.projected', { years: data.projected.years })}
              value={formatEstimate(data.projected.amount)}
              sub={
                data.avgTer != null
                  ? t('kpi.projectedNote', { ter: num2(data.projected.ter) })
                  : t('kpi.projectedNoteDefault', { ter: num2(data.projected.ter) })
              }
              subClass="text-ink-faint"
            />
          </div>

          <div className="grid grid-cols-2 items-start gap-6 max-lg:grid-cols-1">
            <Card className="animate-rise">
              <h2 className="font-display text-lg tracking-tight">{t('byAccount.title')}</h2>
              {data.byAccount.length === 0 ? (
                <p className="py-4 text-sm text-ink-faint">{t('byAccount.empty')}</p>
              ) : (
                <ByAccountList rows={data.byAccount} />
              )}
            </Card>

            <Card className="animate-rise">
              <h2 className="mb-4 font-display text-lg tracking-tight">{t('byYear.title')}</h2>
              {data.byYear.length === 0 ? (
                <p className="py-4 text-sm text-ink-faint">{t('byYear.empty')}</p>
              ) : (
                <ChartFrame
                  className="h-56"
                  name={t('byYear.title')}
                  data={seriesData(
                    data.byYear,
                    { name: t('common:chart.year'), label: (y) => String(y.year) },
                    [
                      {
                        name: t('byAccount.fees'),
                        value: (y) => y.fees,
                        format: (v) => formatEur(v),
                      },
                    ],
                  )}
                >
                  <BarChart data={data.byYear} margin={{ top: 8, right: 8, left: 8, bottom: 0 }}>
                    <XAxis dataKey="year" {...AXIS} />
                    {/* The shared euro axis, which the privacy switch blanks. */}
                    <YAxis {...eurAxis(pf, 44)} />
                    {/* Named, or recharts labels the row with the `dataKey`. */}
                    <Tooltip
                      isAnimationActive={false}
                      content={<ChartTooltip />}
                      formatter={eurTooltip(t('byAccount.fees'))}
                      cursor={BAR_CURSOR}
                    />
                    {/* On the series, so the tooltip has a swatch to draw. */}
                    <Bar dataKey="fees" fill="var(--fee)" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ChartFrame>
              )}
              {/* Fees typed on a line carry no date, so they count in the total and in no year. */}
              {undated && <p className="mt-3 text-xs text-ink-faint">{t('byYear.undated')}</p>}
            </Card>
          </div>

          <FundsCard funds={data.funds} />
        </>
      )}

      {/* Outside the empty state: a reader can declare fees before there is anything to show. */}
      {data.platform.accounts.length > 0 && <PlatformCard platform={data.platform} />}
    </div>
  );
}

/** Each account's fees with its share of the total, said over the span it is a share of. */
function ByAccountList({ rows }: { rows: FeesData['byAccount'] }) {
  const { t } = useTranslation('fees');
  const total = sumAmounts(rows.map((a) => a.fees));
  const shares = apportionPercents(
    rows.map((a) => (amountRatio(a.fees, total, 4) ?? 0) * 100),
    0,
  );
  return (
    <>
      <p className="mb-4 mt-1 text-xs text-ink-faint">
        <MoneyText>{t('byAccount.span', { total: formatEur(total) })}</MoneyText>
      </p>
      <ul className="grid grid-cols-[minmax(0,1fr)_auto_auto] gap-x-4 gap-y-3">
        {rows.map((a, i) => (
          <li
            key={a.accountId}
            className="col-span-full grid grid-cols-subgrid items-baseline gap-y-1.5 text-sm"
          >
            <span className="min-w-0">
              <span className="font-medium">{a.name}</span>
              <span className="ml-2 text-xs text-ink-faint">{categoryLabel(a.category)}</span>
            </span>
            <span className="text-right text-xs text-ink-faint">
              {shares[i]}
              {pctSign()}
            </span>
            <span className="whitespace-nowrap text-right tnum text-fee">
              <Money>{formatEur(a.fees)}</Money>
            </span>
            <div className="col-span-full h-1.5 overflow-hidden rounded-full bg-surface-2">
              <div
                className="h-full rounded-full"
                style={{ width: `${Math.max(shares[i]!, 1)}%`, background: 'var(--fee)' }}
              />
            </div>
          </li>
        ))}
      </ul>
    </>
  );
}

/** Platform fees the reader declares account by account; nothing ships a tariff to fall back on. */
function PlatformCard({ platform }: { platform: FeesData['platform'] }) {
  const { t } = useTranslation('fees');
  const open = platform.accounts.filter((a) => !a.archived);
  const closed = platform.accounts.filter((a) => a.archived);
  const list = 'flex flex-col @[66rem]:block @[66rem]:columns-2 @[66rem]:gap-0';

  return (
    <Card className="@container animate-rise overflow-hidden !p-0">
      <div className="border-b border-line px-5 pt-5">
        <SectionTitle
          className="mb-4"
          title={t('platform.title')}
          info={`${t('platform.info')}\n\n${t('platform.annualInfo')}`}
          aside={t('platform.subtitle')}
        />
      </div>

      <ul aria-label={t('platform.title')} className={list}>
        {open.map((a) => (
          <PlatformRow key={a.accountId} account={a} />
        ))}
      </ul>

      {/* Closed accounts last and apart: still listed for their past, no longer billed. */}
      {closed.length > 0 && (
        <>
          <div className="border-b border-line px-5 pb-2 pt-5">
            <SectionTitle level={3} size="sm" title={t('platform.closed')} />
            <p className="measure-note mt-1 text-xs text-ink-faint">{t('platform.archivedNote')}</p>
          </div>
          <ul aria-label={t('platform.closed')} className={`${list} opacity-55`}>
            {closed.map((a) => (
              <PlatformRow key={a.accountId} account={a} />
            ))}
          </ul>
        </>
      )}

      <div className="flex flex-col gap-2 px-5 pb-5 pt-4 text-xs text-ink-faint">
        {platform.annual !== null && (
          <p className="measure-note">
            <Money>{t('platform.totalAnnual', { amount: formatEur(platform.annual) })}</Money>
          </p>
        )}
        {/* A status, so it is heard going away when the last account is filled. */}
        {platform.undeclared > 0 && (
          <p role="status" className="measure-note">
            {t(platform.annual === null ? 'platform.noneDeclared' : 'platform.floor', {
              count: platform.undeclared,
              total: platform.openAccounts,
            })}
          </p>
        )}
      </div>
    </Card>
  );
}

/**
 * One account's declared fee, in euros or as a percentage of its value, committed on blur
 * like the TER field. The placeholder is a dash: anything else would suggest a rate.
 */
function PlatformRow({ account }: { account: FeesData['platform']['accounts'][number] }) {
  const { t } = useTranslation('fees');
  const qc = useQueryClient();
  const storedUnit = account.annualPct !== null ? 'pct' : 'eur';
  const stored = account.annualPct ?? account.annual;
  const [unit, setUnit] = useState<'eur' | 'pct'>(storedUnit);
  const [typed, setTyped] = useState(stored !== null ? decimalText(stored, activeLocale()) : '');
  const [rejected, setRejected] = useState(false);
  const mut = useMutation({
    mutationFn: (body: Record<string, string>) => api.patch(`/accounts/${account.accountId}`, body),
    onSuccess: () => qc.invalidateQueries({ queryKey: qk.fees() }),
  });

  const commit = (as: 'eur' | 'pct') => {
    const raw = decimalInput(typed, activeLocale()) ?? '';
    if (raw !== '' && !(as === 'pct' ? PLATFORM_PERCENT : PLATFORM_AMOUNT).test(raw)) {
      return setRejected(true);
    }
    setRejected(false);
    if (raw === '' ? stored === null : as === storedUnit && raw === String(stored)) return;
    // Emptying clears whichever unit is on file.
    const field =
      (raw === '' ? storedUnit : as) === 'pct' ? 'platformFeeAnnualPct' : 'platformFeeAnnual';
    mut.mutate({ [field]: raw });
  };

  // Unknown, nil and a cost read apart at a glance; the first is never written as a zero.
  const cost =
    account.annual === null ? (
      <span className="text-ink-faint">{t('platform.undeclaredMark')}</span>
    ) : account.annual === 0 ? (
      <span className="text-ink-soft">{t('platform.free')}</span>
    ) : (
      <span className="font-medium tnum text-fee">
        <Money>{t('platform.perYear', { amount: formatEur(account.annual) })}</Money>
      </span>
    );

  return (
    <li className="@container break-inside-avoid border-b border-line px-5 py-3">
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-2 @[26rem]:grid-cols-[minmax(0,1fr)_auto_8.5rem]">
        <div className="min-w-0 break-words">
          <div className="text-sm font-medium">{account.name}</div>
          <div className="text-xs text-ink-faint">{categoryLabel(account.category)}</div>
        </div>
        <div className="col-span-2 row-start-2 flex items-center gap-2 @[26rem]:col-span-1 @[26rem]:col-start-2 @[26rem]:row-start-1">
          <input
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            onBlur={() => commit(unit)}
            onKeyDown={(e) =>
              e.key === 'Enter' && !composing(e.nativeEvent) && e.currentTarget.blur()
            }
            inputMode="decimal"
            aria-label={t('platform.annualLabelOf', { name: account.name })}
            aria-invalid={rejected || undefined}
            placeholder={t('platform.placeholder')}
            className={`w-16 rounded-[var(--radius-sm)] border bg-surface px-2 py-1 text-right text-sm tnum text-ink pointer-coarse:min-h-9 ${account.annual === null ? 'border-dashed' : ''}`}
          />
          <Select
            dense
            value={unit}
            ariaLabel={t('platform.unitOf', { name: account.name })}
            options={[
              { value: 'eur', label: t('platform.unitEur') },
              { value: 'pct', label: t('platform.unitPct') },
            ]}
            onChange={(next) => {
              setUnit(next);
              if (typed.trim() !== '') commit(next);
            }}
          />
        </div>
        <div className="col-start-2 row-start-1 whitespace-nowrap text-right text-sm @[26rem]:col-start-3">
          {cost}
        </div>
        {rejected && (
          <span role="alert" className="col-span-full text-xs text-negative">
            {t(unit === 'pct' ? 'platform.badPercent' : 'platform.badAmount')}
          </span>
        )}
      </div>
    </li>
  );
}

/** The running costs of every fund held, and the one field a reader edits from here. */
function FundsCard({ funds }: { funds: FeesData['funds'] }) {
  const { t } = useTranslation('fees');
  // The card, not the window, carries the measure; the rows put back the 20px edges.
  const { ref: cardRef, narrow } = useNarrowerThan(FUNDS_MIN_WIDTH);
  return (
    <Card className="@container animate-rise overflow-hidden !p-0" ref={cardRef}>
      <div className="px-5 pt-5">
        <SectionTitle
          className="mb-4"
          title={t('funds.title')}
          info={t('funds.terInfo')}
          aside={t('funds.subtitle')}
        />
      </div>
      {funds.length === 0 ? (
        <p className="px-5 pb-4 text-sm text-ink-faint">{t('funds.empty')}</p>
      ) : narrow ? (
        /* Too narrow for four columns: each fund becomes a record, figures labelled. */
        <RecordList label={t('funds.title')}>
          {funds.map((f) => (
            <FundRow key={f.holdingId} fund={f} narrow />
          ))}
        </RecordList>
      ) : (
        /* Room inside the scroller for the head mark's tap square, which `overflow-x-auto` clips. */
        <div className="overflow-x-auto pointer-coarse:pt-2">
          <table className="w-full min-w-[26rem] text-sm">
            <thead>
              <tr className="border-b border-line text-xs uppercase tracking-wider text-ink-faint">
                <th className="py-2 pl-5 text-left font-medium">{t('funds.name')}</th>
                <th className={`py-2 text-right font-medium ${FUNDS_FIGURE_COL}`}>
                  {t('funds.value')}
                </th>
                <th className={`py-2 text-right font-medium ${FUNDS_FIGURE_COL}`}>
                  <span className="inline-flex items-center gap-1">
                    {t('funds.terCol')}
                    <InfoDot text={t('funds.terInfo')} title={t('funds.terCol')} align="right" />
                  </span>
                </th>
                <th className={`py-2 pr-5 text-right font-medium ${FUNDS_FIGURE_COL}`}>
                  {t('funds.annualCost')}
                </th>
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
  const [ter, setTer] = useState(fund.ter != null ? decimalText(fund.ter, activeLocale()) : '');
  const mut = useMutation({
    // The line's own route, the one that repairs any of its fields.
    mutationFn: (value: string | null) =>
      api.patch(`/accounts/${fund.accountId}/holdings/${fund.holdingId}`, { ter: value }),
    onSuccess: () => qc.invalidateQueries({ queryKey: qk.fees() }),
  });
  const commit = () => {
    const raw = decimalInput(ter, activeLocale()) ?? '';
    // The shape the API accepts: 0 to 100, four decimals, sent as typed.
    if (raw !== '' && !/^(100(\.0{1,4})?|\d{1,2}(\.\d{1,4})?)$/.test(raw)) return;
    const next = raw === '' ? null : raw;
    if (next === (fund.ter != null ? String(fund.ter) : null)) return;
    mut.mutate(next);
  };
  const value = fund.value !== null ? <Money>{formatEur(fund.value)}</Money> : '—';
  const annualCost = fund.annualCost != null ? <Money>{formatEur(fund.annualCost)}</Money> : '—';
  // Named by the column head, or by the word beside it in the narrow shape.
  const terField = (
    <input
      id={terId}
      value={ter}
      onChange={(e) => setTer(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => e.key === 'Enter' && !composing(e.nativeEvent) && e.currentTarget.blur()}
      inputMode="decimal"
      aria-label={narrow ? undefined : t('funds.terCol')}
      placeholder={t('funds.terPlaceholder')}
      className="w-16 rounded-[var(--radius-sm)] border bg-surface px-2 py-1 text-right text-sm tnum text-ink pointer-coarse:min-h-9"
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
