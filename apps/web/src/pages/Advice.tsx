import { useMemo } from 'react';
import { Link } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { api } from '../lib/api';
import { qk } from '../lib/queryKeys';
import { Button, Card, EmptyState, Skeleton, CardSkeleton } from '../components/ui';
import { LoadError } from '../components/LoadError';
import { IconCheck, IconInfo, IconAlert } from '../components/icons';
import { useUiLocale } from '../lib/useUiLocale';
import { daysUntil, delayIn } from '../lib/date';

type RecoSeverity = 'good' | 'info' | 'warning';

interface Recommendation {
  id: string;
  category: string;
  severity: RecoSeverity;
  title: string;
  detail: string;
  metric: string | null;
  /** The day the advice counts down to, `YYYY-MM-DD`, or null when it counts down to nothing. */
  deadline: string | null;
}

interface RecommendationsResponse {
  /** Null when no dimension applied: unknown health, not perfect health. */
  score: number | null;
  recommendations: Recommendation[];
}

/**
 * The three severities, and the tokens they are drawn in.
 *
 * `info` cannot be a chart hue such as `--c-cash`: those are tuned to stay apart from
 * their neighbours in a series, never to hold text. As `info`, `--c-cash` puts the icon
 * at 2.42:1 against the card on five palettes and the metric at 2.72:1 on eleven, under
 * floors of 3 and 4.5. An
 * informational line has no polarity to announce, so it takes the body ink the rest of
 * the card is written in, which is the same answer `CushionDialog` already gives.
 */
const SEVERITY = {
  warning: { icon: IconAlert, color: 'var(--negative)' },
  info: { icon: IconInfo, color: 'var(--ink-soft)' },
  good: { icon: IconCheck, color: 'var(--positive)' },
} as const;

/**
 * How long is left, beside the day itself.
 *
 * The card already carried the date and left the reader to do the subtraction. The
 * delay joins it rather than replacing it: the reader wants to know when, and how long
 * that is. It takes the body ink and the smaller size the detail sentence below is
 * written in, so the date stays the figure of the card and this qualifies it, which is
 * the same hierarchy the score caption and the disclaimer already use. No badge and no
 * colour of its own: a delay has no polarity to announce that the severity has not
 * announced already.
 *
 * Read one after the other, the two say "01/08/2027" then "Dans 487 jours", which
 * complete each other and repeat nothing, so neither needs to be hidden from a screen
 * reader or relabelled for one.
 *
 * `now` is passed in rather than read here so that every card of one render counts from
 * the same instant, and it is not memoised anywhere: the response it belongs to sits in
 * the query cache and can be a day older than the reader's screen, which is exactly how
 * a delay rendered once comes to tell the past.
 */
function Delay({ day, now }: { day: string; now: Date }) {
  const { t } = useTranslation('advice');
  const days = daysUntil(day, now);
  if (days === null) return null;
  const { unit, count } = delayIn(days);
  return (
    <span className="text-xs font-normal text-ink-soft">{t(`deadline.${unit}`, { count })}</span>
  );
}

/**
 * Score band: >=80 solid, 60-79 fair, otherwise needs-attention. Green / amber / red.
 *
 * The middle band was `--c-cash` too, and it paints the band's word, its progress bar and
 * nothing else. `--gold` is the token this app already reserves for the middle of a
 * three-band verdict (`MonteCarlo` grades a success rate with exactly `--positive` /
 * `--gold` / `--negative`), and it is held at the text floor on the twenty-four palettes.
 */
function scoreBand(score: number): { key: 'strong' | 'good' | 'watch'; color: string } {
  if (score >= 80) return { key: 'strong', color: 'var(--positive)' };
  if (score >= 60) return { key: 'good', color: 'var(--gold)' };
  return { key: 'watch', color: 'var(--negative)' };
}

export function Advice() {
  const { t } = useTranslation('advice');
  // Every title, detail and metric below is written by the API, in the language the
  // request carries. `lib/api.ts` puts that language in `Accept-Language` on its own,
  // so the URL needs nothing; the key does, or the French answer fetched first stays
  // on screen after a switch.
  const lang = useUiLocale();
  const { data, isLoading, isError, isFetching, refetch } = useQuery({
    queryKey: qk.recommendations(lang),
    queryFn: () => api.get<RecommendationsResponse>('/recommendations'),
  });

  const band = useMemo(() => (data?.score != null ? scoreBand(data.score) : null), [data]);
  // The instant every delay below is counted from: this render, and nothing the response
  // carries. A delay is the one figure a cached answer cannot hold, since the answer
  // outlives the day it was fetched on and the number does not. Deliberately not
  // memoised, so a reader who comes back the next day and reloads is counted from that
  // day, not from the one their query cache was filled on.
  const now = new Date();

  return (
    <div className="flex w-full flex-col gap-6">
      <header>
        <h1 className="font-display text-2xl tracking-tight">{t('title')}</h1>
        <p className="mt-1 text-sm text-ink-soft">{t('subtitle')}</p>
      </header>

      {isLoading && (
        <>
          <Card>
            <Skeleton className="h-3 w-40" />
            <Skeleton className="mt-2 h-12 w-32" />
            <Skeleton className="mt-4 h-2 w-full" />
          </Card>
          <CardSkeleton lines={3} />
          <CardSkeleton lines={3} />
        </>
      )}
      {/* This page was the one that already said something when its request failed,
          and it said it as a red line with no way to ask again. It joins the shared
          treatment so the whole app answers a failure the same way. */}
      {isError && !data && <LoadError onRetry={() => void refetch()} retrying={isFetching} />}

      {/* Nothing to measure: no score at all rather than a made-up one. The card
          that used to stand here read 100 / 100 "Solide" on a full green bar for an
          account holding nothing, which is the one reading a newcomer must not be
          given. It says what the page will hold and points at what fills it. */}
      {data && data.score == null && data.recommendations.length === 0 && (
        <EmptyState
          title={t('score.unknown.title')}
          help={t('score.unknown.help')}
          action={
            <Link to="/ajouter">
              <Button>{t('score.unknown.cta')}</Button>
            </Link>
          }
          footnote={t('disclaimer')}
        />
      )}

      {data && (data.score != null || data.recommendations.length > 0) && (
        <div className="flex flex-col gap-6">
          {/* Portfolio-health score, when there is one to show */}
          {band && (
            <Card>
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <p className="text-xs font-medium uppercase tracking-wide text-ink-faint">
                    {t('score.label')}
                  </p>
                  <div className="mt-1 flex items-baseline gap-2">
                    <span className="font-display text-5xl tabular-nums leading-none">
                      {data.score}
                    </span>
                    <span className="text-lg text-ink-faint">/ 100</span>
                  </div>
                </div>
                {/* Neutral ground, coloured word: twelve percent of the band's own colour
                    behind the band's own word reads 4.24:1 on four palettes, and no share
                    saves it (an accent is already at its floor against `--surface-2`). */}
                <span
                  className="rounded-full bg-surface-2 px-3 py-1 text-sm font-medium"
                  style={{ color: band.color }}
                >
                  {t(`score.band.${band.key}`)}
                </span>
              </div>
              <div className="mt-4 h-2 overflow-hidden rounded-full bg-surface-2">
                <div
                  className="h-full rounded-full transition-all"
                  style={{ width: `${data.score}%`, background: band.color }}
                />
              </div>
              <p className="mt-3 text-xs text-ink-faint">{t('score.caption')}</p>
            </Card>
          )}

          {/* Recommendation list, worst-first (already ordered by the API) */}
          {data.recommendations.length === 0 ? (
            <p className="text-sm text-ink-soft">{t('empty')}</p>
          ) : (
            <div className="flex flex-col gap-3">
              {data.recommendations.map((r) => {
                const sev = SEVERITY[r.severity];
                const Icon = sev.icon;
                return (
                  <div
                    key={r.id}
                    className="rounded-card border border-line bg-surface p-4 shadow-[var(--shadow-card)]"
                    // Severity is already spelled out twice inside the card, by the icon
                    // and by the tint behind it, so it does not need a rule down the side
                    // as well. It is kept at the edge all the same, as the card's own
                    // border tinted towards the severity colour: the whole perimeter
                    // rather than one thick side, which reads at a glance down a list
                    // without turning every recommendation into a tab.
                    style={{ borderColor: `color-mix(in srgb, ${sev.color} 45%, var(--line))` }}
                  >
                    <div className="flex items-start gap-3">
                      <span
                        className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full"
                        style={{ background: `color-mix(in srgb, ${sev.color} 12%, transparent)` }}
                      >
                        <Icon style={{ color: sev.color }} />
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                          <div className="flex items-center gap-2">
                            <h2 className="font-medium">{r.title}</h2>
                            <span className="rounded-full bg-surface-2 px-2 py-0.5 text-[11px] max-md:text-xs font-medium text-ink-soft">
                              {t(`category.${r.category}`)}
                            </span>
                          </div>
                          {r.metric && (
                            <span className="flex flex-wrap items-baseline justify-end gap-x-2 tabular-nums text-sm font-medium">
                              <span style={{ color: sev.color }}>{r.metric}</span>
                              {r.deadline && <Delay day={r.deadline} now={now} />}
                            </span>
                          )}
                        </div>
                        <p className="mt-1 text-sm text-ink-soft">{r.detail}</p>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          <p className="text-xs text-ink-faint">{t('disclaimer')}</p>
        </div>
      )}
    </div>
  );
}
