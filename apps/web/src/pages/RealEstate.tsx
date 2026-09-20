import { useEffect, useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, Navigate, useParams, useSearchParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { accountCategoryOf } from '@badlen/shared';
import { api } from '../lib/api';
import { useAuth } from '../auth/AuthProvider';
import { LoadError } from '../components/LoadError';
import { Button, Card, StatTile, Skeleton, CardSkeleton } from '../components/ui';
import { formatEur } from '../lib/format';
import type { PropertyRow, RealEstateResponse } from '../lib/realEstate';
import { LoanBlock } from './realEstate/LoanBlock';
import { ArchivedMark, PropertyCard } from './realEstate/propertyCards';
import { PropertyEditDialog } from './realEstate/PropertyEditDialog';
import type { AccountRow } from '../lib/accounts';
import { DetailRows } from '../components/accounts/DetailRows';
import { PerformanceTab } from '../components/accounts/PerformanceTab';
import { CategoryDistribution } from '../components/accounts/DistributionTab';
import { MovementsTab } from '../components/accounts/MovementsTab';
import { TabbedDetail } from '../components/accounts/TabbedDetail';
import {
  categoryTabPath,
  categoryTabs,
  splitAccountsByCategory,
  type AccountCategoryGroup,
  type CategoryTabKey,
} from '../components/accounts/categories';

/**
 * The real-estate category, at its own short address.
 *
 * Its properties had two screens until 2026-09-05: this one, with the surface, the
 * address and the loan, and `/patrimoine/immobilier`, with the generic table of accounts --
 * the same asset shown twice, once badly.
 *
 * So this page is the category: the standard header at the top -- its value, its
 * performance and its ring, through the very same components Livrets and Actions & Fonds
 * draw -- and under it a body specialised for what this class of asset is. That is the
 * shape the other categories keep too: they have a table where this one has property
 * cards, and nothing about them has to move.
 *
 * The address is `/patrimoine/immobilier`, under the category it is: it had a path of its
 * own at the root while every other category hung off /patrimoine, so the same screen read
 * under two shapes of address depending on which category it showed. `/immobilier` is in
 * bookmarks and still answers -- `RealEstateMoved` in `App` sends it here with its tab and
 * its query.
 */
export function RealEstate() {
  const { t } = useTranslation('realEstate');
  const { t: tWealth } = useTranslation('wealth');
  const { tab: tabSlug } = useParams();
  // The accounts of this category, for the header a category draws: the value it is
  // worth, the ring dividing it, and the perimeter its movements are read over.
  const { data: accounts } = useQuery({
    queryKey: ['accounts'],
    queryFn: () => api.get<AccountRow[]>('/accounts'),
  });
  const group = useMemo<AccountCategoryGroup | null>(() => {
    const split = splitAccountsByCategory(accounts ?? []);
    return split.assets.find((g) => g.key === 'immobilier') ?? null;
  }, [accounts]);
  const { user } = useAuth();
  const qc = useQueryClient();
  const canEdit = !user?.isDemo;
  // 'new' opens the sheet in create mode; a PropertyRow opens it in edit mode.
  const [editing, setEditing] = useState<PropertyRow | 'new' | null>(null);
  const [params, setParams] = useSearchParams();
  const { data, isError, isFetching, refetch } = useQuery({
    queryKey: ['real-estate'],
    queryFn: () => api.get<RealEstateResponse>('/real-estate'),
  });

  // Deep link from the "Complete my wealth" page (?add=1) opens the
  // create sheet straight away, then drops the param so a refresh does not reopen it.
  useEffect(() => {
    if (params.get('add')) {
      setEditing('new');
      params.delete('add');
      setParams(params, { replace: true });
    }
  }, [params, setParams]);
  const invalidate = () => {
    for (const key of ['real-estate', 'dashboard', 'insights', 'analytics', 'accounts']) {
      void qc.invalidateQueries({ queryKey: [key] });
    }
  };

  /* A slug this category does not answer comes out on its short address, which is what
     every other category does one level up (`Accounts`): the long form of the first tab,
     `/patrimoine/immobilier/biens`, and any slug nobody minted. */
  const tabs = categoryTabs('immobilier');
  if (tabSlug && tabSlug !== tabs[1]!.slug) {
    return <Navigate to={categoryTabPath('immobilier', tabs[0]!.slug)} replace />;
  }

  const hasContent = data && (data.properties.length > 0 || data.loans.length > 0);
  /* The walls, which is what this page can treat: the surface, the address, the loan and
     its schedule. Paper real estate is a category of /patrimoine now -- it was listed here
     under a heading of its own, in a card carrying none of the columns above.

     Asked of `accountCategoryOf`, the same owner the API's `totals.propertyValue` narrows
     itself with, and not of `kind !== 'scpi'` written again here: a paper kind added to
     that table would otherwise get a card on this page and stay out of the tile above it. */
  const physical =
    data?.properties.filter(
      (p) => accountCategoryOf({ type: 'real_estate', realEstateKind: p.kind }) !== 'papier',
    ) ?? [];
  /* Every loan whose card no property card above is drawing -- against `physical` and not
     against `data.properties`, which is the whole difference. A SCPI bought on credit is
     in `properties` and carries its loan, so asking the wider list answered "this loan has
     a card" about a card this page does not draw: 36 000 of a reader's debt appeared on no
     screen of the application. */
  const unlinkedLoans =
    data?.loans.filter((l) => !physical.some((p) => p.loan?.accountId === l.accountId)) ?? [];

  /* Everything this page is about, minus the heading: the retained form puts a
     category's own header over it instead of this page's own, and the two shapes share
     one body rather than keeping two copies of it. */
  const body = (
    <>
      {/* A skeleton is a promise that something is coming. When the request has
          failed it is a promise that will not be kept, and this page shimmered for
          as long as the reader watched it. */}
      {isError && !data && <LoadError onRetry={() => void refetch()} retrying={isFetching} />}

      {!data && !isError && (
        <>
          <div className="grid grid-cols-3 gap-4 max-md:grid-cols-1">
            <CardSkeleton />
            <CardSkeleton />
            <CardSkeleton />
          </div>
          <Card>
            <Skeleton className="h-6 w-48" />
            <Skeleton className="mt-4 h-2.5 w-full" />
            <Skeleton className="mt-6 h-52 w-full" />
          </Card>
        </>
      )}

      {data && !hasContent && (
        <Card className="animate-rise">
          <div className="flex flex-col items-center gap-4 py-12 text-center">
            <svg
              width={40}
              height={40}
              viewBox="0 0 24 24"
              fill="none"
              stroke="var(--ink-faint)"
              strokeWidth={1.5}
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden
            >
              <path d="M3 10.5 12 3l9 7.5" />
              <path d="M5 9.5V21h14V9.5" />
              <path d="M9 21v-6h6v6" />
            </svg>
            {/* The line above the button used to be the whole answer: "Aucun bien
                immobilier ni crédit enregistré", which names what is absent and
                nothing of what this page does with a property once there is one. */}
            <h2 className="font-display text-lg tracking-tight">{t('empty')}</h2>
            <p className="measure-line text-sm text-ink-soft">{t('emptyHelp')}</p>
            {canEdit ? (
              <Button onClick={() => setEditing('new')}>{t('emptyCta')}</Button>
            ) : (
              <Link to="/ajouter">
                <Button>{t('emptyCta')}</Button>
              </Link>
            )}
          </div>
        </Card>
      )}

      {hasContent && (
        <>
          <div className="grid grid-cols-3 gap-4 max-md:grid-cols-1">
            <StatTile
              card
              label={t('totals.value')}
              money
              value={formatEur(data!.totals.propertyValue)}
            />
            <StatTile
              card
              label={t('totals.debt')}
              money
              value={formatEur(data!.totals.debt)}
              valueClass="text-negative"
            />
            <StatTile
              card
              label={t('totals.equity')}
              money
              value={formatEur(data!.totals.equity)}
              valueClass="text-positive"
            />
          </div>

          {/* Every property open, not only the first: the detail under the card is what
              this page is opened for. */}
          {physical.map((p) => (
            <PropertyCard
              key={p.accountId}
              property={p}
              defaultOpen
              canEdit={canEdit}
              onEdit={() => setEditing(p)}
            />
          ))}
          {/* Every loan no property card above is drawing: a consumer loan, a loan on
              paper real estate, one whose property has been deleted. */}
          {unlinkedLoans.map((l) => (
            <Card key={l.accountId}>
              <div className="mb-3 flex flex-wrap items-center gap-2">
                <h2 className="font-display text-xl tracking-tight">{l.name}</h2>
                {l.archived && <ArchivedMark />}
              </div>
              <LoanBlock loan={l} />
            </Card>
          ))}
        </>
      )}

      {editing && (
        <PropertyEditDialog
          property={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={invalidate}
        />
      )}
    </>
  );

  /* The retained form: the standard header of a category, then this body. Through the
     very same components every other category draws — `DetailRows` for the band, and
     `TabbedDetail` for the frame — so "it looks like the others" is not a resemblance
     somebody maintains, it is the same code. */
  if (group) {
    const onTab: CategoryTabKey = tabSlug === tabs[1]!.slug ? 'transactions' : 'assets';
    return (
      <TabbedDetail
        // The category's own label, from the one table that holds them, so this
        // heading and the sidebar entry that reaches it cannot come to say two things.
        title={group.label}
        subtitle={tWealth('accounts.accountCount', { count: group.accounts.length })}
        amount={group.total}
        tabs={tabs.map((it) => ({
          key: it.key,
          slug: it.slug,
          label: tWealth(`accounts.tab.${it.labelKey}`),
          // Built where every other category's tabs are built, so the first tab writes
          // no segment of its own here either.
          to: categoryTabPath('immobilier', it.slug),
          end: it.key === 'assets',
        }))}
        tab={onTab}
      >
        {onTab === 'transactions' ? (
          <MovementsTab accounts={group.accounts} />
        ) : (
          <DetailRows
            performance={<PerformanceTab scope={{ kind: 'category', categoryKey: 'immobilier' }} />}
            distribution={<CategoryDistribution group={group} />}
            contents={<div className="flex flex-col gap-6">{body}</div>}
            analysis={null}
          />
        )}
      </TabbedDetail>
    );
  }

  return (
    <div className="flex w-full flex-col gap-6">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl tracking-tight">{t('title')}</h1>
          <p className="mt-1 text-sm text-ink-soft">{t('subtitle')}</p>
        </div>
        {canEdit && hasContent && (
          <Button className="shrink-0" onClick={() => setEditing('new')}>
            {t('addButton')}
          </Button>
        )}
      </header>
      {body}
    </div>
  );
}
