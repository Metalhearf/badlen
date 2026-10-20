import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { clsx } from 'clsx';
import { compareAmounts, progressRatio } from '@badlen/shared';
import { formatEur, formatPercent } from '../../lib/format';
import { Money, MoneyText } from '../../lib/privacy';
import { CATEGORY_COLOR } from '../../lib/assetClasses';
import { CATEGORY_ICON, IconPlus } from '../icons';
import { Button, Card } from '../ui';
import { useNarrowerThan } from '../../lib/useNarrowerThan';
import { RecordCard, RecordFact, RecordList } from '../recordList';
import {
  categoryTabPath,
  categoryTabs,
  netWorthOf,
  pocketGround,
  splitIntoPockets,
  type AccountCategoryGroup,
  type CategorySplit,
  type PocketGroup,
  type WealthPocket,
} from '../../lib/wealthScreen';

/**
 * A share of the assets, in whole percent, except when whole percent would call it
 * nothing: "0 % des actifs" against a family the reader can see named tells them it
 * weighs nothing while showing them that it does.
 */
function sharePercent(ratio: number): string {
  const pct = ratio * 100;
  return formatPercent(pct, pct < 1 ? 1 : 0);
}

/**
 * A category's hue, taken down to the weight this screen draws colour at.
 *
 * Every band and every mark here is a tint of the chart hue rather than the hue itself:
 * what the page is for is the figures, and a full-strength colour behind every one of
 * them is the noise this redraw set out to remove. A mix with `transparent` and not with
 * a surface token, so the same expression works on the card and on its hover.
 */
function tint(colour: string): string {
  return `color-mix(in oklab, ${colour} 62%, transparent)`;
}

/** A category's hue, with the fallback a category the API grew and the web app has not
    been told about yet falls back to everywhere else on this screen. */
function colourOf(key: string): string {
  return CATEGORY_COLOR[key] ?? 'var(--c-other)';
}

/**
 * The shape of the whole, as a band of the three pockets carrying what they say.
 *
 * A band of colour alone is decoration, and was rejected as such; a band that writes its
 * own figures inside itself is the chart this screen leads with. Which is why the height
 * is the one that holds a line of text and not a hairline: the reader has the share of
 * what they can spend, what they have placed and what is tied up before reading a row.
 *
 * Three segments and not eight families: eight lengths side by side compare to nothing,
 * and the statement under this is where a family is read.
 *
 * A segment names itself only once it is wide enough to hold the whole line — never a cut
 * word, never a smaller type. Below that it keeps its length and its colour, and the
 * legend under the band, which is there in every case, is what names it.
 *
 * The threshold is the text and not a share of the total, because a tenth of the assets is
 * wide on a desk and narrow in a hand: measured in the browser, the longest of the six
 * lines the two languages spell is « Immobilisé · 73 % » at 100,7 px, and 128 px is that
 * plus the segment's own padding and the digit a hundred percent would add.
 *
 * Out of the reading order: the legend under it carries the same words, and the shares
 * are in the statement besides.
 */
function PocketBand({ parts }: { parts: { key: WealthPocket; share: number }[] }) {
  const { t } = useTranslation('wealth');
  const line = (p: { key: WealthPocket; share: number }) =>
    `${t(`accounts.pocket.${p.key}`)} · ${sharePercent(p.share)}`;

  return (
    <>
      <span aria-hidden className="mt-3 flex h-[30px] gap-1">
        {parts.map((p) => (
          <span
            key={p.key}
            className="@container flex items-center overflow-hidden rounded-[3px] px-[9px]"
            // `overflow-hidden` is what lets a segment shrink under its own label rather
            // than push the band wider than the card.
            style={{ flexGrow: p.share, flexBasis: 0, backgroundColor: pocketGround(p.key) }}
          >
            <span className="invisible text-xs font-medium whitespace-nowrap @[8rem]:visible">
              {line(p)}
            </span>
          </span>
        ))}
      </span>
      <p className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs text-ink-soft">
        {parts.map((p) => (
          <span key={p.key} className="flex items-center gap-1.5 whitespace-nowrap">
            <span
              aria-hidden
              className="size-2 shrink-0 rounded-[2px]"
              style={{ backgroundColor: pocketGround(p.key) }}
            />
            {line(p)}
          </span>
        ))}
      </p>
    </>
  );
}

/**
 * What the screen answers first: what the reader is worth, and the sum it comes from.
 *
 * Masked amounts leave it standing, because the mask is on the figures and not on the
 * shares: the band and the percentages are what the rest of the app keeps visible in
 * that mode (`usePrivacyFormat`), and a proportion tells nobody what a total is.
 */
function NetWorthCard({ split }: { split: CategorySplit }) {
  const { t } = useTranslation('wealth');
  const worth = netWorthOf(split);
  const owes = compareAmounts(worth.liabilities, '0') > 0;
  // The statement's order, so the band reads left to right as the list under it reads
  // top to bottom.
  const parts = splitIntoPockets(split.assets)
    .map((p) => ({ key: p.key, share: progressRatio(p.total, split.assetTotal) ?? 0 }))
    .filter((p) => p.share > 0);

  return (
    <Card>
      <p className="text-xs uppercase tracking-wider text-ink-faint">{t('accounts.net.title')}</p>
      <p
        className={clsx(
          'tnum mt-1 truncate font-display text-4xl tracking-tight',
          compareAmounts(worth.net, '0') < 0 && 'text-negative',
        )}
      >
        <Money>{formatEur(worth.net)}</Money>
      </p>
      {parts.length > 0 && <PocketBand parts={parts} />}
      <p className="measure-line mt-3 text-sm text-ink-soft">
        <MoneyText>
          {owes
            ? t('accounts.net.note', {
                gross: formatEur(worth.gross),
                debt: formatEur(worth.liabilities),
              })
            : t('accounts.net.noDebt', { gross: formatEur(worth.gross) })}
        </MoneyText>
      </p>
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
          style={{ backgroundColor: tint(colourOf(group.key)) }}
        />
        <Icon width={17} height={17} className="shrink-0 text-ink-soft" />
        <span className="min-w-0 truncate font-medium">{group.label}</span>
      </span>
    </Link>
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
 * rather than a list — "my first three families are 94 % of what I own" is read off it
 * without a length being drawn anywhere. It is null on the debts, which are never a
 * share of the assets.
 */
function LedgerRow({
  group,
  assetTotal,
  cumulative,
}: {
  group: AccountCategoryGroup;
  assetTotal: string;
  cumulative: number | null;
}) {
  const { t } = useTranslation('wealth');
  const sign = compareAmounts(group.total, '0');
  const ratio = cumulative !== null && sign > 0 ? progressRatio(group.total, assetTotal) : null;

  return (
    <RecordCard
      title={<FamilyName group={group} />}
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
        <>
          <span>{t('accounts.accountCount', { count: group.accounts.length })}</span>
          {ratio !== null && cumulative !== null && (
            <span className="flex items-baseline gap-2">
              <RecordFact label={t('accounts.ledger.colShare')} className="tnum">
                {sharePercent(ratio)}
              </RecordFact>
              <RecordFact
                label={t('accounts.ledger.colCumulative')}
                className="tnum text-ink-faint"
              >
                {t('accounts.ledger.cumulative', { pct: formatPercent(cumulative * 100, 1) })}
              </RecordFact>
            </span>
          )}
        </>
      }
    />
  );
}

/**
 * The statement, in a box wide enough to hold its five figures in columns.
 *
 * Columns are the point of this shape and not decoration: a run of amounts in the same
 * place down the page compares without a single length being drawn, which is what
 * replaced the rail. The pockets are row groups rather than tables of their own, so the
 * columns stay one set from the first family to the last.
 */
function LedgerTable({
  pockets,
  split,
  cumulative,
}: {
  pockets: PocketGroup[];
  split: CategorySplit;
  cumulative: Map<string, number>;
}) {
  const { t } = useTranslation('wealth');
  const head = 'py-2.5 font-medium';

  return (
    <table className="w-full text-sm">
      <caption className="sr-only">{t('accounts.assetsTitle')}</caption>
      <thead>
        <tr className="border-b border-line text-xs uppercase tracking-wider text-ink-faint">
          <th className={`${head} pl-5 text-left`}>{t('accounts.ledger.colFamily')}</th>
          <th className={`${head} pl-3 text-left`}>{t('accounts.ledger.colAccounts')}</th>
          <th className={`${head} pl-3 text-right`}>{t('accounts.ledger.colValue')}</th>
          <th className={`${head} pl-3 text-right`}>{t('accounts.ledger.colShare')}</th>
          <th className={`${head} pr-5 pl-3 text-right`}>{t('accounts.ledger.colCumulative')}</th>
        </tr>
      </thead>
      {pockets.map((pocket) => {
        const share = progressRatio(pocket.total, split.assetTotal);
        return (
          <tbody key={pocket.key}>
            <tr className="border-b border-line">
              <th scope="rowgroup" colSpan={2} className="py-2.5 pl-5 text-left font-medium">
                {t(`accounts.pocket.${pocket.key}`)}{' '}
                <span className="text-xs font-normal text-ink-faint">
                  {t(`accounts.pocket.${pocket.key}Hint`)}
                </span>
              </th>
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
                <tr key={group.key} className="border-b border-line last:border-0">
                  <td className="py-2 pl-9">
                    <FamilyName group={group} />
                  </td>
                  <td className="py-2 pl-3 text-ink-faint">
                    {t('accounts.accountCount', { count: group.accounts.length })}
                  </td>
                  <td className="tnum py-2 pl-3 text-right">
                    <Money>{formatEur(group.total)}</Money>
                  </td>
                  <td className="tnum py-2 pl-3 text-right">
                    {ratio !== null && sharePercent(ratio)}
                  </td>
                  <td className="tnum py-2 pr-5 pl-3 text-right text-ink-faint">
                    {formatPercent((cumulative.get(group.key) ?? 0) * 100, 1)}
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
          <td className="tnum py-3 pl-3 text-right">{formatPercent(100, 0)}</td>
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
}: {
  pockets: PocketGroup[];
  split: CategorySplit;
  cumulative: Map<string, number>;
}) {
  const { t } = useTranslation('wealth');

  return (
    <>
      {pockets.map((pocket) => {
        const share = progressRatio(pocket.total, split.assetTotal);
        return (
          <section key={pocket.key}>
            <div className="flex flex-wrap items-baseline justify-between gap-x-3 border-b border-line px-5 pt-4 pb-2">
              <h3 className="text-sm font-medium">
                {t(`accounts.pocket.${pocket.key}`)}{' '}
                <span className="text-xs font-normal text-ink-faint">
                  {t(`accounts.pocket.${pocket.key}Hint`)}
                </span>
              </h3>
              <span className="tnum text-sm">
                <Money>{formatEur(pocket.total)}</Money>
                {share !== null && (
                  <span className="ml-2 text-xs text-ink-faint">{sharePercent(share)}</span>
                )}
              </span>
            </div>
            <RecordList label={t(`accounts.pocket.${pocket.key}`)}>
              {pocket.groups.map((group) => (
                <LedgerRow
                  key={group.key}
                  group={group}
                  assetTotal={split.assetTotal}
                  cumulative={cumulative.get(group.key) ?? 0}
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
 * The statement: every family the reader holds, in three pockets, with no length drawn
 * anywhere in it.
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
function Ledger({ split }: { split: CategorySplit }) {
  const pockets = splitIntoPockets(split.assets);
  const cumulative = new Map<string, number>();
  let seen = 0;
  for (const pocket of pockets)
    for (const group of pocket.groups) {
      seen += progressRatio(group.total, split.assetTotal) ?? 0;
      cumulative.set(group.key, seen);
    }
  const { ref, narrow } = useNarrowerThan(34 * 16);
  const shape = { pockets, split, cumulative };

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
          <Button>
            <IconPlus width={16} height={16} />
            {t('accounts.complete')}
          </Button>
        </Link>
      </div>

      <NetWorthCard split={split} />

      <section className="flex flex-col gap-3">
        <h2 className="font-display text-xl tracking-tight">{t('accounts.assetsTitle')}</h2>
        {split.assets.length === 0 ? (
          <p className="text-sm text-ink-soft">{t('accounts.empty')}</p>
        ) : (
          <Ledger split={split} />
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
