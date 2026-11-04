import { useEffect, useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { DEFAULT_GROWTH_RATE_PCT } from '@badlen/shared';
import { api } from '../lib/api';
import { qk } from '../lib/queryKeys';
import { Button, DecimalInput, EmptyState } from '../components/ui';
import { LoadError } from '../components/LoadError';
import { usePreference } from '../lib/preferences';
import { formatThreshold, type Milestone } from './projections/milestone';
import { ForwardCurveCard } from './projections/ForwardCurveCard';
import { IndependenceCard } from './projections/IndependenceCard';
import { MilestonesCard } from './projections/MilestonesCard';

interface AnalyticsResponse {
  rate: number;
  milestones: Milestone[];
  series: { date: string; total: number }[];
}

export function Projections() {
  const { t } = useTranslation('analytics');
  const [rate, setRate] = useState(DEFAULT_GROWTH_RATE_PCT);
  const [seeded, setSeeded] = useState(false);

  // The reader's own rung, as it is stored: a decimal string, empty when they have none.
  // The server is what puts it on the ladder, so it belongs in the query key rather than
  // in an invalidation somewhere: the answer really does depend on it, and saying so here
  // means a save redraws without anyone having to remember to ask.
  const [ownMilestone, setOwnMilestone] = usePreference('customMilestone', '');

  const { data, isError, isLoading, isFetching, refetch } = useQuery({
    queryKey: qk.analytics('projections', rate, ownMilestone),
    queryFn: () => api.get<AnalyticsResponse>(`/analytics?rate=${rate}`),
    placeholderData: keepPreviousData,
  });

  // Picks up the default rate returned by the API on first load.
  useEffect(() => {
    if (data && !seeded) {
      setRate(data.rate);
      setSeeded(true);
    }
  }, [data, seeded]);

  const milestones = data?.milestones ?? [];
  const latestNet = data?.series?.length ? data.series[data.series.length - 1]!.total : 0;

  // The empty-state sentence names the bottom rung of the ladder, which is Insee's first
  // decile of household net wealth: a survey figure, revised with every wave, and it was
  // typed out as "4 600 EUR" in both locale files beside a table that already carries it.
  // The first rung with a share is that decile, the million and the reader's own rung
  // carry none, so the sentence reads the ladder it is describing. The server always
  // sends the ten steps of that ladder, nine of them with a share.
  const firstRung = milestones.find((m) => m.share !== null)!;

  return (
    <div className="flex flex-col gap-6">
      {/* The rate sits beside the title and not in a card: the curve, the ladder and the
          independence card all read it. */}
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
        <div>
          <h1 className="font-display text-3xl tracking-tight">{t('projections.title')}</h1>
          <p className="mt-1 text-sm text-ink-soft">{t('projections.subtitle')}</p>
        </div>
        <div className="flex flex-col items-start gap-1 sm:ml-auto sm:items-end">
          <label className="flex items-center gap-2 text-sm text-ink-soft">
            {t('projections.growth')}
            <DecimalInput
              value={rate}
              onValue={(v) => setRate(v ?? 0)}
              className="control-fill w-20 rounded-[var(--radius-sm)] border bg-surface px-2.5 py-1.5 text-right text-sm tnum text-ink pointer-coarse:min-h-9"
            />
            <span>{t('projections.perYear')}</span>
          </label>
          <p className="text-xs text-ink-faint sm:max-w-xs sm:text-right">
            {t('projections.growthScope')}
          </p>
        </div>
      </div>

      {/* Everything below compounds one answer, so without it the page is a heading
          and nothing else: every card is gated on a figure that is only there when
          the request landed. Said here, under the title, rather than left blank. */}
      {isError && !data && <LoadError onRetry={() => void refetch()} retrying={isFetching} />}

      {/* Nothing to project from. Every figure of this page compounds the latest net
          worth, and compounding zero is zero at any rate and any horizon: the card
          below drew eleven milestones whose date was a dash, one per line, which is a
          list that answers nothing and cannot be acted on from here. Said once, with
          the way out, instead.

          `data &&` is not decoration: with the request failed there is no net worth to
          read either, `latestNet` falls back to the same zero, and this card told a
          reader with a six-figure portfolio that they had nothing to project. The
          milestones block below says what actually happened, and offers to ask
          again. */}
      {!isLoading && data && latestNet <= 0 && (
        <EmptyState
          title={t('projections.nothing.title')}
          help={t('projections.nothing.help', { first: formatThreshold(firstRung.threshold) })}
          action={
            <Link to="/ajouter">
              <Button>{t('projections.nothing.cta')}</Button>
            </Link>
          }
          footnote={t('projections.nothing.footnote')}
        />
      )}

      <ForwardCurveCard latestNet={latestNet} rate={rate} milestones={milestones} />

      <MilestonesCard
        milestones={milestones}
        latestNet={latestNet}
        loading={isLoading}
        answered={data !== undefined}
        ownMilestone={ownMilestone}
        onOwnMilestoneChange={setOwnMilestone}
      />

      {/* Last, and after the two cards that answer the page's own question. It reads a
          book most readers do not keep, and it held the top of the page: 236 px at 1280
          and 560 px at 390 before the projection curve, which is what a reader came here
          for. */}
      <IndependenceCard latestNet={latestNet} rate={rate} />
    </div>
  );
}
