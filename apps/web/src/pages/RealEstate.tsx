import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { api } from '../lib/api';
import { useAuth } from '../auth/AuthProvider';
import { LoadError } from '../components/LoadError';
import { Button, Card, StatTile, Skeleton, CardSkeleton } from '../components/ui';
import { formatEur } from '../lib/format';
import type { PropertyRow, RealEstateResponse } from '../lib/realEstate';
import { LoanBlock } from './realEstate/LoanBlock';
import { PaperCard, PropertyCard } from './realEstate/propertyCards';
import { PropertyEditDialog } from './realEstate/PropertyEditDialog';

export function RealEstate() {
  const { t } = useTranslation('realEstate');
  const { user } = useAuth();
  const qc = useQueryClient();
  const canEdit = !user?.isDemo;
  // 'new' opens the sheet in create mode; a PropertyRow opens it in edit mode.
  const [editing, setEditing] = useState<PropertyRow | 'new' | null>(null);
  const [params, setParams] = useSearchParams();
  const { data, error, isError, isFetching, refetch } = useQuery({
    queryKey: ['real-estate'],
    queryFn: () => api.get<RealEstateResponse>('/real-estate'),
  });

  // Deep link from the "Complete my wealth" page (/immobilier?add=1) opens the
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

  const hasContent = data && (data.properties.length > 0 || data.loans.length > 0);
  // Physical properties get the full m2 / address / loan treatment; SCPI ("paper
  // real estate") is a holding, so it lives in its own lighter section.
  const physical = data?.properties.filter((p) => p.kind !== 'scpi') ?? [];
  const paper = data?.properties.filter((p) => p.kind === 'scpi') ?? [];
  const unlinkedLoans =
    data?.loans.filter((l) => !data.properties.some((p) => p.loan?.accountId === l.accountId)) ??
    [];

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

      {/* A skeleton is a promise that something is coming. When the request has
          failed it is a promise that will not be kept, and this page shimmered for
          as long as the reader watched it. */}
      {isError && !data && (
        <LoadError error={error} onRetry={() => void refetch()} retrying={isFetching} />
      )}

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
            <p className="max-w-prose text-sm text-ink-soft">{t('emptyHelp')}</p>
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
              value={formatEur(data.totals.propertyValue)}
            />
            <StatTile
              card
              label={t('totals.debt')}
              money
              value={formatEur(data.totals.debt)}
              valueClass="text-negative"
            />
            <StatTile
              card
              label={t('totals.equity')}
              money
              value={formatEur(data.totals.equity)}
              valueClass="text-positive"
            />
          </div>

          {/* Group heading shown only when both kinds coexist. */}
          {physical.length > 0 && paper.length > 0 && (
            <h2 className="font-display text-lg tracking-tight">{t('groups.physical')}</h2>
          )}
          {physical.map((p, i) => (
            <PropertyCard
              key={p.accountId}
              property={p}
              defaultOpen={i === 0}
              canEdit={canEdit}
              onEdit={() => setEditing(p)}
            />
          ))}
          {/* Loans not attached to a property (rare) still get a card. */}
          {unlinkedLoans.map((l) => (
            <Card key={l.accountId}>
              <LoanBlock loan={l} />
            </Card>
          ))}

          {paper.length > 0 && (
            <div className="flex flex-col gap-3">
              <div>
                <h2 className="font-display text-lg tracking-tight">{t('groups.paper')}</h2>
                <p className="mt-0.5 text-xs text-ink-faint">{t('groups.paperNote')}</p>
              </div>
              <div className="grid grid-cols-2 gap-4 max-md:grid-cols-1">
                {paper.map((p) => (
                  <PaperCard
                    key={p.accountId}
                    property={p}
                    canEdit={canEdit}
                    onEdit={() => setEditing(p)}
                  />
                ))}
              </div>
            </div>
          )}
        </>
      )}

      {editing && (
        <PropertyEditDialog
          property={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={invalidate}
        />
      )}
    </div>
  );
}
