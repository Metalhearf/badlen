import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { clsx } from 'clsx';
import { compareAmounts, progressRatio, subtractAmounts } from '@badlen/shared';
import { formatEur, formatPercent } from '../../lib/format';
import { Money } from '../../lib/privacy';
import { CATEGORY_ICON, IconPlus } from '../icons';
import { Button, Card, fitFigure } from '../ui';
import { InfoDot } from '../HoverCard';
import { useNarrowerThan } from '../../lib/useNarrowerThan';
import { useActiveSegment } from '../../lib/useActiveSegment';
import { RecordCard, RecordFact, RecordList } from '../recordList';
import { WealthRing } from './WealthRing';
import {
  categoryTabPath,
  categoryTabs,
  familyHue,
  netWorthOf,
  pocketShade,
  sharePercent,
  splitIntoPockets,
  type AccountCategoryGroup,
  type CategorySplit,
  type PocketGroup,
} from '../../lib/wealthScreen';

/**
 * What the screen answers first: what the reader is worth, and the sum it comes from.
 *
 * Masked amounts leave it standing, because the mask is on the figures and not on the
 * shares: the drawing and the percentages are what the rest of the app keeps visible in
 * that mode (`usePrivacyFormat`), and a proportion tells nobody what a total is. Every
 * amount a drawing writes goes through `Money` like any other, so the shape of the wealth
 * survives the switch and the size of it does not.
 */
type Segment = ReturnType<typeof useActiveSegment>;

/** Lit while the ring or the legend points at the same pocket or family. */
const lit = (segment: Segment, key: string) => segment.active === key && 'bg-surface-2';

function NetWorthCard({ split, segment }: { split: CategorySplit; segment: Segment }) {
  const { t } = useTranslation('wealth');
  const worth = netWorthOf(split);
  const owes = compareAmounts(worth.liabilities, '0') > 0;

  return (
    <Card className="@container">
      {/* In a row the figure, the ring and a legend in `text-xs` measure 1 020 px with their
          gaps, so from 64rem (1 024) they sit side by side; from 80rem the legend and the gaps
          take back their room (1 187 px), and what is left gathers on the right. */}
      <div className="flex flex-col @[64rem]:flex-row @[64rem]:items-center @[64rem]:gap-6 @[80rem]:gap-16">
        <div className="contents @[64rem]:block">
          <p className="text-xs uppercase tracking-wider text-ink-faint">
            {t('accounts.net.title')}
          </p>
          <p
            className={clsx(
              '@container tnum mt-1 whitespace-nowrap font-display text-4xl tracking-tight @[64rem]:[container-type:normal]',
              compareAmounts(worth.net, '0') < 0 && 'text-negative',
            )}
          >
            <span style={fitFigure(formatEur(worth.net))}>
              <Money>{formatEur(worth.net)}</Money>
            </span>
          </p>
          <dl className="order-last mt-3 grid w-fit grid-cols-[auto_auto] gap-x-6 gap-y-0.5 text-sm">
            <dt className="text-ink-soft">{t('accounts.net.assets')}</dt>
            <dd className="tnum text-right">
              <Money>{formatEur(worth.gross)}</Money>
            </dd>
            <dt className="text-ink-soft">{t('accounts.net.debts')}</dt>
            <dd className="tnum text-right">
              <Money>{formatEur(owes ? subtractAmounts('0', worth.liabilities) : '0')}</Money>
            </dd>
          </dl>
        </div>
        {/* Nothing to share out at 0 €: an empty ring and a legend of 0,0 % say nothing true. */}
        {compareAmounts(split.assetTotal, '0') > 0 && (
          <WealthRing split={split} segment={segment} />
        )}
      </div>
    </Card>
  );
}

/* 36px tall under a coarse pointer, the reach every other name on this screen is given
   (see `AssetName`). `flex-col` and not padding, which would pull the name away from the
   amount it shares a line with. */
const REACH =
  'block min-w-0 rounded-[var(--radius-sm)] text-sm hover:text-brand focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand pointer-coarse:flex pointer-coarse:min-h-9 pointer-coarse:flex-col pointer-coarse:justify-center';

/**
 * The name of a family, as the one thing on its line that is a link.
 *
 * The whole row is not: a row carries five figures, and a link that swallowed them would
 * announce "Livrets 18 000,00 EUR 2 comptes 5 % cumul 4,5 %" as its own name. The reach
 * is the one `AssetName` gives every other name on this screen.
 */
function FamilyName({ group }: { group: AccountCategoryGroup }) {
  const Icon = CATEGORY_ICON[group.key] ?? CATEGORY_ICON.autre!;
  return (
    <Link to={categoryTabPath(group.key, categoryTabs(group.key)[0]!.slug)} className={REACH}>
      <span className="flex min-w-0 items-center gap-2">
        <span
          aria-hidden
          className="size-2 shrink-0 rounded-[2px]"
          style={{ background: familyHue(group.key) }}
        />
        <Icon width={17} height={17} className="shrink-0 text-ink-soft" />
        <span className="min-w-0 truncate font-medium">{group.label}</span>
      </span>
    </Link>
  );
}

/**
 * How many accounts a family holds, beside its name: muted, out of the link, and heard as
 * "2 comptes" rather than a bare "(2)".
 */
function AccountCount({ group }: { group: AccountCategoryGroup }) {
  const { t } = useTranslation('wealth');
  const said = t('accounts.accountCount', { count: group.accounts.length });
  return (
    <span className="shrink-0 text-xs text-ink-faint" title={said}>
      <span aria-hidden>({group.accounts.length})</span>
      <span className="sr-only">{said}</span>
    </span>
  );
}

/** A family's name and its count, on one line. */
function FamilyLabel({ group }: { group: AccountCategoryGroup }) {
  return (
    <span className="flex min-w-0 items-center gap-1.5">
      <FamilyName group={group} />
      <AccountCount group={group} />
    </span>
  );
}

/**
 * A row's weight as a length, on one scale for the whole statement: the heaviest pocket is
 * the full track, so a family's bar and a pocket's compare directly. The share is written
 * beside it, so the bar is not read out.
 */
function LedgerBar({ total, scale, color }: { total: string; scale: string; color: string }) {
  const ratio = Math.max(0, progressRatio(total, scale) ?? 0);
  return (
    <span aria-hidden className="block h-2.5">
      <span
        className="block h-full min-w-0.5 rounded-r-[3px]"
        style={{ width: `${ratio * 100}%`, background: color }}
      />
    </span>
  );
}

/** What is owed, in the two words that never leave each other: the sign and the noun. */
function OwedMark() {
  const { t } = useTranslation('wealth');
  // A debt is never told from an asset by colour alone, here or anywhere on this screen.
  return <span className="ml-1 text-xs text-ink-faint">{t('accounts.owed')}</span>;
}

/**
 * One family of the statement: what it is, what it holds, what it weighs.
 *
 * `cumulative` is the running share down the page and is what makes this a ranking
 * rather than a list — "my first three families are 94 % of what I own". It is null on the
 * debts, which are never a share of the assets.
 */
function LedgerRow({
  group,
  assetTotal,
  cumulative,
  scale,
  segment,
}: {
  group: AccountCategoryGroup;
  assetTotal: string;
  cumulative: number | null;
  /** The length of a full bar, or nothing on a row that draws none. */
  scale?: string;
  /** The ring's highlight, on the asset rows that have an arc. */
  segment?: Segment;
}) {
  const { t } = useTranslation('wealth');
  const sign = compareAmounts(group.total, '0');
  const ratio = cumulative !== null && sign > 0 ? progressRatio(group.total, assetTotal) : null;

  return (
    <RecordCard
      {...segment?.highlight(group.key)}
      className={clsx(segment && lit(segment, group.key))}
      title={<FamilyLabel group={group} />}
      amount={
        <RecordFact
          label={t('accounts.ledger.colValue')}
          className={clsx('tnum text-sm font-medium', sign < 0 && 'text-negative')}
        >
          <Money>{formatEur(group.total)}</Money>
          {sign < 0 && <OwedMark />}
        </RecordFact>
      }
      meta={
        ratio !== null &&
        cumulative !== null && (
          // Under the amount, as the share always sat: alone in the row it would go left.
          <span className="ml-auto flex items-baseline gap-2">
            <RecordFact label={t('accounts.ledger.colShare')} className="tnum">
              {sharePercent(ratio)}
            </RecordFact>
            <RecordFact label={t('accounts.ledger.colCumulative')} className="tnum text-ink-faint">
              {t('accounts.ledger.cumulative', { pct: formatPercent(cumulative * 100, 1) })}
            </RecordFact>
          </span>
        )
      }
    >
      {scale && (
        <span className="mt-2 block">
          <LedgerBar total={group.total} scale={scale} color={familyHue(group.key)} />
        </span>
      )}
    </RecordCard>
  );
}

/**
 * The statement, in a box wide enough to hold its five figures in columns.
 *
 * Columns are the point of this shape and not decoration: a run of amounts in the same
 * place down the page compares at a glance, and the bars beside the names on one scale.
 * The pockets are row groups rather than tables of their own, so the columns stay one set
 * from the first family to the last.
 */
function LedgerTable({
  pockets,
  split,
  cumulative,
  scale,
  segment,
}: {
  pockets: PocketGroup[];
  split: CategorySplit;
  cumulative: Map<string, number>;
  scale: string;
  segment: Segment;
}) {
  const { t } = useTranslation('wealth');
  const head = 'py-2.5 font-medium';

  return (
    <table className="w-full text-sm">
      <caption className="sr-only">{t('accounts.assetsTitle')}</caption>
      <thead>
        <tr className="border-b border-line text-xs uppercase tracking-wider text-ink-faint">
          <th className={`${head} pl-5 text-left`}>{t('accounts.ledger.colFamily')}</th>
          <td aria-hidden className="w-2/5" />
          <th className={`${head} pl-3 text-right`}>{t('accounts.ledger.colValue')}</th>
          <th className={`${head} pl-3 text-right`}>{t('accounts.ledger.colShare')}</th>
          <th className={`${head} pr-5 pl-3 text-right`}>{t('accounts.ledger.colCumulative')}</th>
        </tr>
      </thead>
      {pockets.map((pocket) => {
        const share = progressRatio(pocket.total, split.assetTotal);
        return (
          <tbody key={pocket.key}>
            <tr
              {...segment.highlight(pocket.key)}
              className={clsx('border-b border-line', lit(segment, pocket.key))}
            >
              <th scope="rowgroup" className="py-2.5 pl-5 text-left font-medium">
                <span className="inline-flex items-center gap-1.5">
                  {t(`accounts.pocket.${pocket.key}`)}
                  <InfoDot text={t(`accounts.pocket.${pocket.key}Hint`)} />
                </span>
              </th>
              <td className="pl-3">
                <LedgerBar total={pocket.total} scale={scale} color={pocketShade(pocket.key)} />
              </td>
              <td className="tnum py-2.5 pl-3 text-right">
                <Money>{formatEur(pocket.total)}</Money>
              </td>
              <td className="tnum py-2.5 pl-3 text-right text-ink-faint">
                {share !== null && sharePercent(share)}
              </td>
              <td className="pr-5" />
            </tr>
            {pocket.groups.map((group) => {
              const ratio = progressRatio(group.total, split.assetTotal);
              return (
                <tr
                  key={group.key}
                  {...segment.highlight(group.key)}
                  className={clsx('border-b border-line last:border-0', lit(segment, group.key))}
                >
                  <td className="py-2 pl-9">
                    <FamilyLabel group={group} />
                  </td>
                  <td className="pl-3">
                    <LedgerBar total={group.total} scale={scale} color={familyHue(group.key)} />
                  </td>
                  <td className="tnum py-2 pl-3 text-right">
                    <Money>{formatEur(group.total)}</Money>
                  </td>
                  <td className="tnum py-2 pl-3 text-right">
                    {ratio !== null && sharePercent(ratio)}
                  </td>
                  <td className="tnum py-2 pr-5 pl-3 text-right text-ink-faint">
                    {cumulative.has(group.key) &&
                      formatPercent(cumulative.get(group.key)! * 100, 1)}
                  </td>
                </tr>
              );
            })}
          </tbody>
        );
      })}
      <tfoot>
        <tr className="border-t border-line">
          <th scope="row" colSpan={2} className="py-3 pl-5 text-left font-medium">
            {t('accounts.ledger.total')}
          </th>
          <td className="tnum py-3 pl-3 text-right font-medium">
            <Money>{formatEur(split.assetTotal)}</Money>
          </td>
          <td className="tnum py-3 pl-3 text-right">
            {cumulative.size > 0 && formatPercent(100, 0)}
          </td>
          <td className="pr-5" />
        </tr>
      </tfoot>
    </table>
  );
}

/** The same statement stacked, for a box too narrow to hold five columns. */
function LedgerRecords({
  pockets,
  split,
  cumulative,
  scale,
  segment,
}: {
  pockets: PocketGroup[];
  split: CategorySplit;
  cumulative: Map<string, number>;
  scale: string;
  segment: Segment;
}) {
  const { t } = useTranslation('wealth');

  return (
    <>
      {pockets.map((pocket) => {
        const share = progressRatio(pocket.total, split.assetTotal);
        return (
          <section key={pocket.key}>
            <div
              {...segment.highlight(pocket.key)}
              className={clsx(
                'flex flex-wrap items-baseline justify-between gap-x-3 border-b border-line px-5 pt-4 pb-2',
                lit(segment, pocket.key),
              )}
            >
              <h3 className="inline-flex items-center gap-1.5 text-sm font-medium">
                {t(`accounts.pocket.${pocket.key}`)}
                <InfoDot text={t(`accounts.pocket.${pocket.key}Hint`)} />
              </h3>
              <span className="tnum text-sm">
                <Money>{formatEur(pocket.total)}</Money>
                {share !== null && (
                  <span className="ml-2 text-xs text-ink-faint">{sharePercent(share)}</span>
                )}
              </span>
              <span className="mt-1.5 basis-full">
                <LedgerBar total={pocket.total} scale={scale} color={pocketShade(pocket.key)} />
              </span>
            </div>
            <RecordList label={t(`accounts.pocket.${pocket.key}`)}>
              {pocket.groups.map((group) => (
                <LedgerRow
                  key={group.key}
                  group={group}
                  assetTotal={split.assetTotal}
                  cumulative={cumulative.get(group.key) ?? 0}
                  scale={scale}
                  segment={segment}
                />
              ))}
            </RecordList>
          </section>
        );
      })}
      <div className="flex items-baseline justify-between gap-3 border-t border-line px-5 py-3">
        <span className="text-sm font-medium">{t('accounts.ledger.total')}</span>
        <span className="tnum text-sm font-medium">
          <Money>{formatEur(split.assetTotal)}</Money>
        </span>
      </div>
    </>
  );
}

/**
 * The statement: every family the reader holds, in three pockets, each row with its bar.
 *
 * The pockets are the one grouping the page offers above the family, and they answer a
 * question the categories cannot: how much of this can I touch this week. Their order is
 * fixed, nearest to hand first (`WEALTH_POCKETS`); inside one, the heaviest family leads
 * and the running share follows the reading order, so it stays monotone down the page.
 *
 * Two shapes of the same five figures, chosen on the card's own width and never on the
 * window's: the sidebar appears at `md`, so a breakpoint would ask for columns at the
 * moment this box loses a quarter of its room.
 */
function Ledger({ split, segment }: { split: CategorySplit; segment: Segment }) {
  const pockets = splitIntoPockets(split.assets);
  // Left empty at 0 € of assets, where no row is a share of anything.
  const cumulative = new Map<string, number>();
  let seen = 0;
  if (compareAmounts(split.assetTotal, '0') > 0)
    for (const pocket of pockets)
      for (const group of pocket.groups) {
        seen += progressRatio(group.total, split.assetTotal) ?? 0;
        cumulative.set(group.key, seen);
      }
  const { ref, narrow } = useNarrowerThan(34 * 16);
  // The heaviest pocket is the full length of every bar in the statement.
  const scale = pockets.reduce(
    (max, pocket) => (compareAmounts(pocket.total, max) > 0 ? pocket.total : max),
    '0',
  );
  const shape = { pockets, split, cumulative, scale, segment };

  return (
    <Card ref={ref} className="overflow-hidden !p-0">
      {narrow ? <LedgerRecords {...shape} /> : <LedgerTable {...shape} />}
    </Card>
  );
}

/**
 * The home of the wealth screen: what the reader is worth, then everything it is made of.
 *
 * One page and not three to pick between. The maintainer liked a different thing in each of
 * three drawings — the overview at the top, the statement in the middle, the pockets as
 * the grouping — and a setting added is easy while a setting withdrawn is a step back,
 * so the three are folded into one screen rather than offered as a choice.
 */
export function WealthOverview({ split }: { split: CategorySplit }) {
  const { t } = useTranslation('wealth');
  const segment = useActiveSegment();

  return (
    <div className="flex flex-col gap-6">
      {/* The way to add something sits on the one screen the reader opens to look at what
          they own, rather than in the sidebar, which is for going places.

          The header pattern is the app's own: title and subtitle on the left, the one
          primary action on the right, `flex-wrap` so the phone stacks them rather than
          squeezing the label. `items-start` is what keeps the button level with the title
          rather than centred against the two lines under it. */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        {/* `basis-80` is what decides which line the button lands on: given that base the
            block asks for less than it can have, stays level with the button, and `grow`
            hands it back every pixel the button does not use. On a phone the base no
            longer fits beside the button and `flex-wrap` stacks them. */}
        <div className="min-w-0 grow basis-80">
          <h1 className="font-display text-3xl tracking-tight">{t('accounts.title')}</h1>
          <p className="measure-line mt-1 text-sm text-ink-soft">{t('accounts.subtitle')}</p>
        </div>
        <Link to="/ajouter">
          {/* Filled on an empty screen, where it is the only thing worth pressing; outlined
              once there is a wealth to read, where the brand mass would be the loudest thing
              on the page and the net worth the second. */}
          <Button variant={split.assets.length > 0 ? 'outline' : 'primary'}>
            <IconPlus width={16} height={16} />
            {t('accounts.complete')}
          </Button>
        </Link>
      </div>

      <NetWorthCard split={split} segment={segment} />

      <section className="flex flex-col gap-3">
        <h2 className="font-display text-xl tracking-tight">{t('accounts.assetsTitle')}</h2>
        {split.assets.length === 0 ? (
          <p className="text-sm text-ink-soft">{t('accounts.empty')}</p>
        ) : (
          <Ledger split={split} segment={segment} />
        )}
      </section>

      {/* Under a heading of their own, and never under "Actifs": a debt is not something
          owned, and adding one into a total of assets would understate every share drawn
          above it. The dashboard is where the two meet, on one curve. */}
      {split.liabilities.length > 0 && (
        <section className="flex flex-col gap-3">
          <h2 className="font-display text-xl tracking-tight">{t('accounts.liabilitiesTitle')}</h2>
          <p className="measure-line text-sm text-ink-soft">{t('accounts.liabilitiesNote')}</p>
          <Card className="overflow-hidden !p-0">
            <RecordList label={t('accounts.liabilitiesTitle')}>
              {split.liabilities.map((group) => (
                <LedgerRow
                  key={group.key}
                  group={group}
                  assetTotal={split.assetTotal}
                  cumulative={null}
                />
              ))}
            </RecordList>
          </Card>
        </section>
      )}
    </div>
  );
}
