import { useMemo, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { AccountRow } from '../../lib/accounts';
import { Card, Chip, Loading } from '../ui';
import { AccountDistribution, CategoryDistribution, DistributionCard } from './DistributionTab';
import { SECTORS_NAMED } from './AnalysisTab';
import { PALETTE } from '../../lib/assetClasses';
import { useScopeAnalysis, type AnalysisScope, type ScopeAnalysis } from './analysis';
import type { AccountCategoryGroup } from './categories';
import { formatEur, formatPercent } from '../../lib/format';

/**
 * The card that holds more than one reading of one question, behind a selector.
 *
 * The rule the maintainer settled on 2026-09-05: **a tab serves another QUESTION, a selector
 * serves another VIEW of the same one.** The blocks of this screen were sorted by it:
 *
 *  - "what is it made of" — the ring over the lines, and the sector split of those same
 *    lines. One card, two views, which is this file;
 *  - "how did it do" — the performance curve. Its own block;
 *  - "what would leaving it cost" — the tax estimate. Another question, so a tab of its
 *    own (`AccountDetail`). It was a view of the performance card for one day; the maintainer
 *    looked at it and refused it there, in as many words: "je n'aime pas le sélecteur
 *    Fiscalité sur le graph de Performance, pour moi ça ne devrait pas être là";
 *  - "what does holding it cost" — the fee scanner. Another question again, and the only
 *    block left on the bottom row.
 *
 * Not a `TabsBar`: these are not tabs, they carry no address and they must not read as
 * tabs. `Chip`, which is what this app uses for a choice between two readings of one
 * control — the direction filter of the ledger, the periods of a curve.
 */

/** The choice between two readings of one card, as the app's own chip pair. */
function ViewChips<T extends string>({
  views,
  value,
  onChange,
  label,
}: {
  views: { key: T; label: string }[];
  value: T;
  onChange: (next: T) => void;
  label: string;
}) {
  return (
    <div
      role="group"
      aria-label={label}
      className="inline-flex gap-1 rounded-[var(--radius-sm)] border border-line-strong bg-surface p-0.5"
    >
      {views.map((view) => (
        <Chip
          key={view.key}
          type="button"
          active={value === view.key}
          aria-pressed={value === view.key}
          onClick={() => onChange(view.key)}
        >
          {view.label}
        </Chip>
      ))}
    </div>
  );
}

/**
 * How this account is split: over its lines, or over the sectors those lines are in.
 *
 * Both are the same question asked of the same holdings, which is why the sector bars
 * left the bottom row: they were a third of a row of three, beside a fee scanner
 * answering something else and a geographic exposure that answered nothing at all.
 *
 * The sector view is offered only when there is a sector answer to give. The analysis
 * route says how many lines it could break down, and a selector whose second entry
 * always draws an apology is worse than a card with no selector.
 */
export function AccountSplit({ account }: { account: AccountRow }) {
  return (
    <SplitViews
      scope={{ kind: 'account', accountId: account.id }}
      level="account"
      first={(aside) => <AccountDistribution account={account} headerAside={aside} />}
      alone={<AccountDistribution account={account} />}
    />
  );
}

/** The same, one level up: a category divides into its accounts, or into their sectors. */
export function CategorySplit({ group }: { group: AccountCategoryGroup }) {
  return (
    <SplitViews
      scope={{ kind: 'category', categoryKey: group.key }}
      level="category"
      first={(aside) => <CategoryDistribution group={group} headerAside={aside} />}
      alone={<CategoryDistribution group={group} />}
    />
  );
}

/**
 * One card, two readings of "how is it split", and no jump between them.
 *
 * Both views are mounted and laid on one grid cell, so the card is as tall as the taller
 * of the two whichever is on top. Switching then moves nothing under the reader's cursor
 * — the maintainer's own report on 2026-09-05: "ça saute entre Par ligne et Par secteur".
 * Measured on his PEA: 460 px against 622, so 162 px of page moved under the pointer at
 * every press. Height reserved rather than remembered: a `min-height` learnt from the
 * previous render is still a jump the first time.
 *
 * The hidden one is `inert` and `aria-hidden`, so it is neither a tab stop nor a second
 * copy of the same figures for a screen reader. `visibility: hidden` rather than
 * `display: none` is what makes it keep its space.
 *
 * The selector is withheld where the second view has nothing: a perimeter no source can
 * break down by sector draws the ring it always drew, with no control beside it. Same
 * rule as everywhere else on this screen — a block over nothing promises an answer and
 * hands back an apology.
 */
function SplitViews({
  scope,
  level,
  first,
  alone,
}: {
  scope: AnalysisScope;
  level: 'category' | 'account';
  /** The ring over what this perimeter holds, given the selector to draw. */
  first: (aside: ReactNode) => ReactNode;
  /** The same ring with no selector at all, for a perimeter with one reading only. */
  alone: ReactNode;
}) {
  const { t } = useTranslation('wealth');
  const [view, setView] = useState<'line' | 'sector'>('line');
  const { data, isLoading } = useScopeAnalysis(scope);

  const canSector = (data?.sectors.length ?? 0) > 0;
  if (!canSector) return <>{alone}</>;

  const chips = (
    <ViewChips
      views={[
        { key: 'line' as const, label: t('accounts.views.byLine') },
        { key: 'sector' as const, label: t('accounts.views.bySector') },
      ]}
      value={view}
      onChange={setView}
      label={t('accounts.views.viewLabel')}
    />
  );

  return (
    <div className="grid">
      <div
        className="col-start-1 row-start-1 grid"
        style={view === 'line' ? undefined : { visibility: 'hidden' }}
        aria-hidden={view !== 'line'}
        inert={view !== 'line'}
      >
        {first(chips)}
      </div>
      <div
        className="col-start-1 row-start-1 grid"
        style={view === 'sector' ? undefined : { visibility: 'hidden' }}
        aria-hidden={view !== 'sector'}
        inert={view !== 'sector'}
      >
        {isLoading || !data ? (
          <Card>
            <Loading label={t('loading')} />
          </Card>
        ) : (
          <SectorRing data={data} level={level} headerAside={chips} />
        )}
      </div>
    </div>
  );
}

/**
 * The sector split of what this account holds, as the product's own ring.
 *
 * It was a stack of bars until the maintainer asked, on 2026-09-05: "en Exposition
 * sectorielle, pourquoi pas un camembert ?" — and the selector was the argument for it,
 * since it promises two readings of one question and was answering one in a ring and the
 * other in bars.
 *
 * Folded to three named sectors and one "others", which is what the bars did and for the
 * reason written where they were: three is the number a reader holds, and the fourth
 * onward is what a fund is diversified into rather than what it is made of. The ring's
 * own fold is eight, and eight sectors of a world ETF are one smear of colour.
 *
 * The shares are sent as amounts rather than percentages because that is what the card
 * divides, and the amounts are of `sectorCoverageValue` — the part of the account a
 * source can break down. The note under the ring says how much of it that is, exactly as
 * it did under the bars: shares adding to 100 % of two thirds of a portfolio are honest
 * only next to the two thirds.
 */
function SectorRing({
  data,
  level,
  headerAside,
}: {
  data: ScopeAnalysis;
  level: 'category' | 'account';
  headerAside?: ReactNode;
}) {
  const { t } = useTranslation('wealth');
  const complete = data.sectorCoverage >= 99.95;

  /* Every sector, in the order the route ranked them, as amounts of the part of this
     perimeter a source can break down. The fold to four is the card's own (`maxSlices`),
     which is what puts "les autres" at the end of the legend instead of at the top: this
     card sorts by weight, and the tail is the heaviest item of the four. */
  const items = useMemo(
    () =>
      data.sectors.map((sector) => ({
        key: sector.key,
        label: t(`positions.sector.${sector.key}`, sector.key),
        amount: ((sector.pct / 100) * data.sectorCoverageValue).toFixed(2),
      })),
    [data, t],
  );

  return (
    <DistributionCard
      title={t('accounts.analysis.sectors.title')}
      base={PALETTE[0]!}
      // A sector is not a shade of the account's colour: technology and healthcare are
      // not two shades of one thing. The rotating palette the bars used, in the same
      // order, so a reader's colour for a sector survives the change.
      colorOf={(key, i) => (key === '__tail__' ? 'var(--c-other)' : PALETTE[i]!)}
      items={items}
      // Three named and the rest as one, exactly as the bars did.
      maxSlices={SECTORS_NAMED + 1}
      owed={false}
      empty={t(`accounts.analysis.sectors.none.${level}`)}
      nothing={t(`accounts.analysis.sectors.none.${level}`)}
      headerAside={headerAside}
      note={t(
        complete
          ? `accounts.analysis.sectors.coversAll.${level}`
          : `accounts.analysis.sectors.coversPart.${level}`,
        {
          share: formatPercent(data.sectorCoverage, 0),
          amount: formatEur(data.sectorCoverageValue, { decimals: 0 }),
        },
      )}
    />
  );
}
