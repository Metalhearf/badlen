import { useId, useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Bar, BarChart, Tooltip, XAxis, YAxis } from 'recharts';
import { Link } from 'react-router';
import { api } from '../lib/api';
import { AXIS, BAR_CURSOR, eurAxis, eurTooltip } from '../lib/chart';
import { categoryLabel } from '../lib/assetClasses';
import { Button, Card, EmptyState, StatTile, Loading } from '../components/ui';
import { LoadError } from '../components/LoadError';
import { InfoDot } from '../components/HoverCard';
import { RecordCard, RecordFact, RecordList } from '../components/recordList';
import { formatEur, formatNumber } from '../lib/format';
import { Money, usePrivacyFormat } from '../lib/privacy';
import { useNarrowerThan } from '../lib/useNarrowerThan';
import { ChartFrame } from '../components/ChartFrame';
import { ChartTooltip } from '../components/ChartTooltip';

interface FeesData {
  totalPaid: number;
  holdingsFees: number;
  transactionFees: number;
  investedValue: number;
  // Null when no invested line is valued: there is nothing to divide by, and a zero
  // there reads as a portfolio that costs nothing.
  pctOfInvested: number | null;
  avgTer: number | null;
  // `amount` is the funds' ongoing charges and the declared platform fees together, and
  // it is the only one of the three a tile prints; the two parts travel so the note under
  // it can name what it is made of. See the API's own comment for why the per-operation
  // fee is in none of them.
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
    // Null when the line has no known price: neither its value nor the annual
    // cost its TER stands for can be stated.
    value: number | null;
    annualCost: number | null;
  }[];
  // What the reader declared their platforms take, account by account. Null and not zero
  // on an account they have said nothing about: unknown fees, never no fees.
  platform: {
    accounts: {
      accountId: string;
      name: string;
      category: string;
      archived: boolean;
      annual: number | null;
      perOperation: number | null;
      operations: number;
      perOperationToDate: number | null;
    }[];
    undeclared: number;
    openAccounts: number;
    annual: number | null;
    perOperationToDate: number | null;
    operations: number;
  };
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

/**
 * What the platform-fee table needs before it is worth drawing as a table.
 *
 * Five columns, of which four give nothing back: two 64px fields, a count and a euro
 * amount. Wider than the funds table by one column and by the two words its heads take,
 * measured against the same card edges, so the rows turn on their side sooner.
 */
const PLATFORM_MIN_WIDTH = 34 * 16;
/**
 * The share of the table one column of figures claims, once the card is wide enough to
 * give it away.
 *
 * A `w-full` table with one column of words and four of figures hands every pixel of
 * slack to the words: at 1912px the account column came out 757px wide around 134px of
 * name, so the reader met a name, then 460px of nothing, then "PAR AN". That is the void
 * the maintainer reported ("deux blocs qui utilisent pas toute la largeur"), and it is the
 * same defect as a paragraph held to a third of its card -- content laid out for a width
 * it was never asked to use.
 *
 * So the figure columns claim their share instead, and the slack is spread over the four
 * gaps rather than piled into one. Measured at 1912px: the account column falls to 452px
 * and each figure column takes 291px, with the widest name still on one line.
 *
 * Only above 66rem OF CARD, and that threshold is the whole subtlety. A percentage in an
 * auto table layout is not a hint the browser can overrule -- the column takes its share
 * and the content wraps inside it. At a 982px card (a 1280px window) the same
 * percentages pushed the tallest row from 51px to 61px, and at 778px to 81px. 66rem is
 * above both, and a container query and not a breakpoint because the sidebar takes 72px
 * or 248px of the window: what this card has is not what the window has.
 */
const FIGURE_COL = '@[66rem]:w-[18%]';
/** Four figures beside a name, so a fifth of the table each, less what the name keeps. */
const FUNDS_FIGURE_COL = '@[66rem]:w-[22%]';

/**
 * The shape a declared platform fee is accepted in, and the whole of it: a positive
 * amount with at most two decimals, which is `POSITIVE_AMOUNT` on the API's side.
 *
 * No bareme is checked against and none is suggested. This application does not know what
 * any platform charges, so there is no plausible range to hold a figure to -- only the
 * shape of the column it lands in.
 */
const PLATFORM_AMOUNT = /^\d{1,36}(\.\d{1,2})?$/;

export function Fees() {
  const { t } = useTranslation('fees');
  const pf = usePrivacyFormat();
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

  /* And what the reader declared their platforms take counts as something declared: a
     portfolio with no line and no operation but a stated account fee has a cost to show,
     and an empty state over it would hide the one figure its owner had typed. */
  const blank =
    data.totalPaid === 0 &&
    data.byAccount.length === 0 &&
    data.byYear.length === 0 &&
    data.funds.length === 0 &&
    data.investedValue === 0 &&
    data.platform.annual === null &&
    data.platform.perOperationToDate === null;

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
              /* Three sentences at most, and each one earns its place. The first says
                 what rate the funds' half ran at. The second says the declared platform
                 fees are in the figure, and says it without repeating the amount: `sub`
                 is a plain string, so a euro figure put here would be the one on this
                 page privacy mode could not blur -- it is in the card below, where it
                 can be. The third is the honest limit of the whole tile: while an
                 account says nothing, this is a floor, and the count of them is what
                 says so rather than a total that looks finished. */
              sub={[
                data.avgTer != null
                  ? t('kpi.projectedNote', { ter: num2(data.projected.ter) })
                  : t('kpi.projectedNoteDefault', { ter: num2(data.projected.ter) }),
                data.projected.platformAmount > 0 ? t('kpi.projectedPlatform') : null,
                data.platform.undeclared > 0
                  ? t('kpi.projectedFloor', {
                      count: data.platform.undeclared,
                      total: data.platform.openAccounts,
                    })
                  : null,
              ]
                .filter((line) => line !== null)
                .join(' ')}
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
                    {/* Through the shared euro axis, which the privacy switch blanks.
                        Bare ticks here printed the yearly figures beside a masked page. */}
                    <YAxis {...eurAxis(pf, 44)} />
                    {/* The series is named, and not left to be the column it is read
                        from: a formatter answering the amount alone leaves recharts to
                        label the row with the `dataKey`, and the hovered bar said
                        « fees : 28,00 € » to a French reader. It is the same word as
                        the table beside it puts over its own column. */}
                    <Tooltip
                      content={<ChartTooltip />}
                      formatter={eurTooltip(t('byAccount.fees'))}
                      cursor={BAR_CURSOR}
                    />
                    {/* The colour on the series and not on a `<Cell>` per year: every
                        year was already the same terracotta, so the loop said nothing,
                        and a series that declares no colour of its own leaves the hover
                        bubble with no swatch to draw. */}
                    <Bar dataKey="fees" fill="var(--negative)" radius={[4, 4, 0, 0]} />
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

      {/* Outside the empty state on purpose, and the only block on this page that is.
          It is where the reader declares something rather than where the page reports
          something, and a reader whose whole portfolio is one checking account billed per
          operation has fees to state and nothing yet to show. */}
      {data.platform.accounts.length > 0 && <PlatformCard platform={data.platform} />}
    </div>
  );
}

/**
 * What the platform takes, declared by the reader, account by account.
 *
 * This card exists because nothing in this database could answer it. Droits de garde and
 * frais de tenue de compte are charged by name on a statement, they appear on no operation
 * and on no order, and no bareme is shipped to fall back on: what a platform charges
 * differs between two brokers, is renegotiated, and a self-hoster has neither of this
 * repository's own banks. So every figure here is the reader's, and the fields are empty
 * until they type one -- no default, no example, and a dash for a placeholder, because
 * "12 EUR/an" written in grey is a rate suggested.
 *
 * Every account is listed, including the ones nothing is declared for, and those carry the
 * words "Non renseigné" beside their name. That is the whole point of listing them: an
 * account with no figure has unknown fees, not no fees, and a row that merely showed two
 * empty boxes and a dash would read as an account that costs nothing. The footer says the
 * same thing once more as a count, because it is what makes the projection above a floor.
 */
function PlatformCard({ platform }: { platform: FeesData['platform'] }) {
  const { t } = useTranslation('fees');
  // Measured on the card and not on the window, for the reason the funds card gives at
  // length: from `md` up the sidebar takes 72px or 248px of the viewport.
  const { ref: cardRef, narrow } = useNarrowerThan(PLATFORM_MIN_WIDTH);
  const anyArchived = platform.accounts.some((a) => a.archived);

  return (
    <Card className="@container animate-rise overflow-hidden !p-0" ref={cardRef}>
      <div className="px-5 pt-5">
        <div className="mb-1 flex flex-wrap items-baseline justify-between gap-x-3">
          <h2 className="font-display text-lg tracking-tight">{t('platform.title')}</h2>
          <span className="text-xs uppercase tracking-wider text-ink-faint">
            {t('platform.subtitle')}
          </span>
        </div>
        <p className="mb-4 measure-note text-xs text-ink-faint">{t('platform.hint')}</p>
      </div>

      {narrow ? (
        <RecordList label={t('platform.title')}>
          {platform.accounts.map((a) => (
            <PlatformRow key={a.accountId} account={a} narrow />
          ))}
        </RecordList>
      ) : (
        /* The same eight pixels the funds table takes above, for the same reason: a
           scroller clips at its padding box, and the mark in the head loses the top of
           its tap square without them. Under `pointer-coarse:` only. */
        <div className="overflow-x-auto pointer-coarse:pt-2">
          <table className="w-full min-w-[34rem] text-sm">
            <thead>
              <tr className="border-b border-line text-xs uppercase tracking-wider text-ink-faint">
                <th className="py-2 pl-5 text-left font-medium">{t('platform.account')}</th>
                <th className={`py-2 text-right font-medium ${FIGURE_COL}`}>
                  <span className="inline-flex items-center gap-1">
                    {t('platform.annual')}
                    <InfoDot text={t('platform.annualInfo')} title={t('platform.annual')} />
                  </span>
                </th>
                <th className={`py-2 text-right font-medium ${FIGURE_COL}`}>
                  <span className="inline-flex items-center gap-1">
                    {t('platform.perOperation')}
                    <InfoDot
                      text={t('platform.perOperationInfo')}
                      title={t('platform.perOperation')}
                    />
                  </span>
                </th>
                <th className={`py-2 text-right font-medium ${FIGURE_COL}`}>
                  {t('platform.operations')}
                </th>
                <th className={`py-2 pr-5 text-right font-medium ${FIGURE_COL}`}>
                  {t('platform.toDate')}
                </th>
              </tr>
            </thead>
            <tbody>
              {platform.accounts.map((a) => (
                <PlatformRow key={a.accountId} account={a} narrow={false} />
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="flex flex-col gap-2 px-5 pb-5 pt-4 text-xs text-ink-faint">
        {/* What is declared, then what is not, then the two things a declared figure is
            deliberately kept out of. Read in that order because the reader arrives at
            this card from a projection, and the first thing they need is whether the
            figure above them was complete. */}
        {platform.annual !== null && (
          <p className="measure-note">
            <Money>{t('platform.totalAnnual', { amount: formatEur(platform.annual) })}</Money>
          </p>
        )}
        {platform.perOperationToDate !== null && (
          <p className="measure-note">
            <Money>
              {t('platform.totalToDate', {
                count: platform.operations,
                amount: formatEur(platform.perOperationToDate),
              })}
            </Money>
          </p>
        )}
        {/* The unanswered accounts, said as a count and never as a zero. `role="status"`
            because it is the state of the reading and not a fact about the portfolio: a
            reader who has just typed the last of their accounts should hear it go away. */}
        {platform.undeclared > 0 && (
          <p role="status" className="measure-note">
            {t(
              platform.annual === null && platform.perOperationToDate === null
                ? 'platform.noneDeclared'
                : 'platform.floor',
              { count: platform.undeclared, total: platform.openAccounts },
            )}
          </p>
        )}
        {anyArchived && <p className="measure-note">{t('platform.archivedNote')}</p>}
      </div>
    </Card>
  );
}

/** One account's declared fees, in both shapes the card draws. */
function PlatformRow({
  account,
  narrow,
}: {
  account: FeesData['platform']['accounts'][number];
  narrow: boolean;
}) {
  const { t } = useTranslation('fees');
  const annualField = (
    <PlatformField
      accountId={account.accountId}
      field="platformFeeAnnual"
      value={account.annual}
      label={t('platform.annualLabel')}
      labelled={narrow}
    />
  );
  const perOperationField = (
    <PlatformField
      accountId={account.accountId}
      field="platformFeePerOperation"
      value={account.perOperation}
      label={t('platform.perOperationLabel')}
      labelled={narrow}
    />
  );
  // Nothing at all declared: the row says so in words rather than leaving two empty boxes
  // and a dash to be read as an account that costs nothing.
  const undeclared = account.annual === null && account.perOperation === null;
  const toDate =
    account.perOperationToDate !== null ? (
      <Money>{formatEur(account.perOperationToDate)}</Money>
    ) : (
      '—'
    );

  if (narrow) {
    return (
      <RecordCard
        title={<span className="text-sm font-medium">{account.name}</span>}
        amount={
          <RecordFact label={t('platform.toDate')} className="tnum text-sm font-medium">
            {toDate}
          </RecordFact>
        }
        meta={
          <>
            <span>{categoryLabel(account.category)}</span>
            {account.archived && <span>{t('platform.archived')}</span>}
            <span>{t('platform.operationsCount', { count: account.operations })}</span>
            {undeclared && <span className="text-ink-faint">{t('platform.undeclaredMark')}</span>}
          </>
        }
      >
        <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-2">
          <span className="flex items-center gap-2">
            <span className="text-xs text-ink-faint">{t('platform.annual')}</span>
            {annualField}
          </span>
          <span className="flex items-center gap-2">
            <span className="text-xs text-ink-faint">{t('platform.perOperation')}</span>
            {perOperationField}
          </span>
        </div>
      </RecordCard>
    );
  }

  return (
    <tr className="border-b border-line last:border-0">
      <td className="py-2.5 pl-5">
        <span className="font-medium">{account.name}</span>
        <span className="ml-2 text-xs text-ink-faint">{categoryLabel(account.category)}</span>
        {account.archived && (
          <span className="ml-2 text-xs text-ink-faint">{t('platform.archived')}</span>
        )}
        {undeclared && (
          <span className="ml-2 text-xs text-ink-faint">{t('platform.undeclaredMark')}</span>
        )}
      </td>
      <td className="py-2.5 text-right">{annualField}</td>
      <td className="py-2.5 text-right">{perOperationField}</td>
      <td className="py-2.5 text-right tnum text-ink-soft">{account.operations}</td>
      <td className="py-2.5 pr-5 text-right tnum text-ink-soft">{toDate}</td>
    </tr>
  );
}

/**
 * One declared amount, on the account's own repair route.
 *
 * The field opens on the stored figure and commits on blur, exactly as the TER field of
 * the funds table above does: this is a tariff being corrected, not a new statement being
 * added to a running total, so what is in the box is what is on file. Emptying it clears
 * the column, which puts the row back to saying it was not told -- a figure that cannot be
 * taken back makes the first typo permanent.
 *
 * The placeholder is a dash. Anything else -- a plausible amount, a unit, a range -- would
 * be this application suggesting a rate it has no way of knowing, which is the one thing
 * this whole card was built not to do.
 */
function PlatformField({
  accountId,
  field,
  value,
  label,
  labelled,
}: {
  accountId: string;
  field: 'platformFeeAnnual' | 'platformFeePerOperation';
  value: number | null;
  label: string;
  labelled: boolean;
}) {
  const { t } = useTranslation('fees');
  const qc = useQueryClient();
  const [typed, setTyped] = useState(value !== null ? String(value) : '');
  const [rejected, setRejected] = useState(false);
  const mut = useMutation({
    mutationFn: (next: string) => api.patch(`/accounts/${accountId}`, { [field]: next }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['fees'] }),
  });

  const commit = () => {
    const raw = typed.trim().replace(',', '.');
    if (raw !== '' && !PLATFORM_AMOUNT.test(raw)) return setRejected(true);
    setRejected(false);
    if (raw === (value !== null ? String(value) : '')) return;
    mut.mutate(raw);
  };

  return (
    <>
      <input
        value={typed}
        onChange={(e) => setTyped(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
        inputMode="decimal"
        aria-label={labelled ? undefined : label}
        aria-invalid={rejected || undefined}
        placeholder={t('platform.placeholder')}
        className="w-16 rounded-[var(--radius-sm)] border border-line-strong bg-surface px-2 py-1 text-right text-sm tnum text-ink pointer-coarse:min-h-11"
      />
      {rejected && (
        <span role="alert" className="ml-2 text-xs text-negative">
          {t('platform.badAmount')}
        </span>
      )}
    </>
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
    <Card className="@container animate-rise overflow-hidden !p-0" ref={cardRef}>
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
