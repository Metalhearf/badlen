import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { api } from '../lib/api';
import { qk } from '../lib/queryKeys';
import { Button, Card, Chip, EmptyState, Skeleton, CardSkeleton } from '../components/ui';
import { LoadError } from '../components/LoadError';
import { IconCheck, IconInfo, IconAlert } from '../components/icons';
import { useUiLocale } from '../lib/useUiLocale';
import { daysUntil, delayIn } from '../lib/date';
import { accountPath, accountTabPath, categoryTabPath } from '../lib/wealthScreen';
import { categoryLabel } from '../lib/assetClasses';
import { MoneyText } from '../lib/privacy';

type RecoSeverity = 'good' | 'info' | 'warning';

/** What a card is about, when that thing has a screen of its own. See the API's dto. */
type RecoSubject =
  | { kind: 'account'; id: string; category: string }
  | { kind: 'accountCategory'; key: string }
  | { kind: 'cushion' }
  | { kind: 'fees' };

interface Recommendation {
  id: string;
  category: string;
  severity: RecoSeverity;
  title: string;
  detail: string;
  metric: string | null;
  subject: RecoSubject | null;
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
 * `info` cannot be a chart hue: those are tuned to stay apart from their neighbours in a
 * series, never to hold text, and several palettes put them well under the contrast floor.
 * An informational line has no polarity to announce, so it takes the body ink the rest of
 * the card is written in.
 */
const SEVERITY = {
  warning: { icon: IconAlert, color: 'var(--negative)' },
  info: { icon: IconInfo, color: 'var(--ink-soft)' },
  good: { icon: IconCheck, color: 'var(--positive)' },
} as const;

/**
 * The three severities in the order the list already sorts by, which is also the order the
 * filter draws them in: what needs a look first, then what is worth knowing, then what is
 * settled. There is no fourth. In a wealth tracker nothing arrives fast enough to deserve
 * an alarm, so the top level has to be enough to make a reader look rather than enough to
 * frighten them, and a level nothing would ever fill is a filter that lies about its own
 * scale.
 */
const SEVERITIES = ['warning', 'info', 'good'] as const;

/**
 * The tab a card's link opens the account on.
 *
 * Only the ceiling on payments names one: what it talks about is a figure the reader
 * states, and the card holding that figure is on the account's settings tab. Every other
 * card takes the account's own address, whose first tab is named for the shape of the
 * account and is therefore the caller's to guess wrong.
 */
const CAPS_TAB = 'reglages';

/** Where a card's subject is looked at, and what the link to it reads. */
function subjectLink(
  subject: RecoSubject,
  category: string,
): { to: string; labelKey: string; label?: string } {
  switch (subject.kind) {
    case 'account':
      return {
        to:
          category === 'caps'
            ? accountTabPath(subject.category, subject.id, CAPS_TAB)
            : accountPath(subject.category, subject.id),
        labelKey: 'open.account',
      };
    case 'accountCategory':
      return {
        to: categoryTabPath(subject.key, 'comptes'),
        labelKey: 'open.accountCategory',
        label: categoryLabel(subject.key),
      };
    case 'cushion':
      return { to: '/objectifs/matelas', labelKey: 'open.cushion' };
    case 'fees':
      return { to: '/frais', labelKey: 'open.fees' };
  }
}

/**
 * The link to the thing the card is about, under the sentence that names it.
 *
 * A link and not a button: it goes to a page, and a reader who wants it in another tab is
 * entitled to the browser's own ways of doing that. It is left off every card whose
 * subject is the portfolio at large, because a link that lands on an approximation of what
 * was named is worse than no link.
 */
function OpenSubject({ subject, category }: { subject: RecoSubject; category: string }) {
  const { t } = useTranslation('advice');
  const { to, labelKey, label } = subjectLink(subject, category);
  return (
    <Link
      to={to}
      className="mt-2 inline-flex items-center gap-1 text-sm font-medium text-brand hover:underline pointer-coarse:min-h-9"
    >
      {t(labelKey, { name: label })}
      <span aria-hidden>&rarr;</span>
    </Link>
  );
}

/**
 * How long is left, beside the day itself: the reader wants to know when, and how long
 * that is. It takes the body ink and the smaller size of the detail sentence below, so
 * the date stays the figure of the card and this qualifies it. No badge and no colour of
 * its own, a delay having no polarity the severity has not announced already.
 *
 * The two complete each other and repeat nothing, so neither needs hiding from a screen
 * reader.
 *
 * `now` is passed in rather than read here, so every card of one render counts from the
 * same instant, and it is memoised nowhere: the response it belongs to sits in the query
 * cache and can be a day older than the reader's screen.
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

/**
 * The severity filter: three toggles, each carrying how many cards it holds.
 *
 * Toggles rather than one choice at a time, because the question a reader asks is "show me
 * these and those" and a single-choice row cannot answer it without a fourth chip reading
 * "all". A severity that holds nothing keeps its chip and stays pressable: its count is
 * already the answer, and a disabled chip would hide the one reading a reader most wants,
 * which is that they have no alert at all.
 */
function SeverityFilter({
  counts,
  shown,
  onToggle,
}: {
  counts: Record<RecoSeverity, number>;
  shown: Set<RecoSeverity>;
  onToggle: (severity: RecoSeverity) => void;
}) {
  const { t } = useTranslation('advice');
  return (
    /* The frame the window selector is drawn in, for the reason that one has: unticked,
       a chip carries no ground of its own, and three of them unticked on a bare page read
       as a line of text rather than as the control that emptied the list. */
    <div
      className="flex flex-wrap gap-1 self-start rounded-[var(--radius-sm)] field-border control-fill border bg-surface p-0.5"
      role="group"
      aria-label={t('filter.label')}
    >
      {SEVERITIES.map((severity) => {
        const on = shown.has(severity);
        return (
          <Chip
            key={severity}
            active={on}
            aria-pressed={on}
            onClick={() => onToggle(severity)}
            className="gap-2"
          >
            <span
              aria-hidden
              className="h-2 w-2 rounded-full"
              style={{ background: SEVERITY[severity].color }}
            />
            {t(`severity.${severity}`)}
            <span className="text-ink-faint">{counts[severity]}</span>
          </Chip>
        );
      })}
    </div>
  );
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
  // Every severity shown until the reader says otherwise, and held in the page rather than
  // in the address: it is a way of reading the list, not a place, and a reader who comes
  // back to /conseils expects the whole of it.
  const [shown, setShown] = useState<Set<RecoSeverity>>(() => new Set(SEVERITIES));
  const recos = data?.recommendations;
  const counts = useMemo(() => {
    const tally: Record<RecoSeverity, number> = { warning: 0, info: 0, good: 0 };
    for (const r of recos ?? []) tally[r.severity] += 1;
    return tally;
  }, [recos]);
  const filtered = useMemo(
    () => (recos ?? []).filter((r) => shown.has(r.severity)),
    [recos, shown],
  );
  const toggle = (severity: RecoSeverity) =>
    setShown((current) => {
      const next = new Set(current);
      if (!next.delete(severity)) next.add(severity);
      return next;
    });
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

      {/* Nothing to measure: no score at all rather than a made-up one. A card here
          reads 100 / 100 "Solide" on a full green bar for an account holding nothing,
          which is the one reading a newcomer must not be given. This says what the page
          will hold and points at what fills it. */}
      {data && data.score == null && data.recommendations.length === 0 && (
        <EmptyState
          title={t('score.unknown.title')}
          help={t('score.unknown.help')}
          action={
            <Link to="/ajouter">
              <Button>{t('score.unknown.cta')}</Button>
            </Link>
          }
        />
      )}

      {data && (data.score != null || data.recommendations.length > 0) && (
        <div className="flex flex-col gap-6">
          {/* Portfolio-health score, when there is one to show */}
          {band && (
            <Card>
              <p className="text-xs font-medium uppercase tracking-wider text-ink-faint">
                {t('score.label')}
              </p>
              {/* The band beside the score it names, not at the far end of a wide card. */}
              <div className="mt-1 flex flex-wrap items-baseline gap-x-2 gap-y-1">
                <span className="font-display text-5xl tabular-nums leading-none">
                  {data.score}
                </span>
                <span className="mr-2 text-lg text-ink-faint">/ 100</span>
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
                  className="h-full rounded-full transition-[width]"
                  style={{ width: `${data.score}%`, background: band.color }}
                />
              </div>
              <p className="mt-3 text-xs text-ink-faint">{t('score.caption')}</p>
              <p className="mt-1 text-xs text-ink-faint">{t('score.disclaimer')}</p>
            </Card>
          )}

          {/* Recommendation list, worst-first (already ordered by the API) */}
          {data.recommendations.length === 0 ? (
            <p className="text-sm text-ink-soft">{t('empty')}</p>
          ) : (
            <div className="@container flex flex-col gap-3">
              <SeverityFilter counts={counts} shown={shown} onToggle={toggle} />
              {/* Nothing left under the filter, which is an answer and not an accident:
                  the reader asked for a severity they hold none of, and the sentence says
                  which rather than leaving the page blank under three chips. */}
              {filtered.length === 0 && (
                <EmptyState
                  title={t(shown.size === 0 ? 'filter.none.title' : 'filter.empty.title')}
                  help={t(shown.size === 0 ? 'filter.none.help' : 'filter.empty.help')}
                  action={
                    <Button variant="outline" onClick={() => setShown(new Set(SEVERITIES))}>
                      {t('filter.showAll')}
                    </Button>
                  }
                />
              )}
              {/* Two columns once the list is about 1 500px of window wide: one card a line
                  there put its figure 1 300px from its title. */}
              <div className="grid gap-3 @min-[75rem]:grid-cols-2">
                {filtered.map((r) => {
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
                          style={{
                            background: `color-mix(in srgb, ${sev.color} 12%, transparent)`,
                          }}
                        >
                          <Icon style={{ color: sev.color }} />
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                            <h2 className="font-medium">{r.title}</h2>
                            <span className="rounded-full bg-surface-2 px-2 py-0.5 text-[11px] max-md:text-xs font-medium text-ink-soft">
                              {t(`category.${r.category}`)}
                            </span>
                          </div>
                          {/* Under the title at every width, where the eye already is. */}
                          {r.metric && (
                            <p className="mt-0.5 flex flex-wrap items-baseline gap-x-2 tabular-nums text-sm font-medium">
                              <span style={{ color: sev.color }}>
                                <MoneyText>{r.metric}</MoneyText>
                              </span>
                              {r.deadline && <Delay day={r.deadline} now={now} />}
                            </p>
                          )}
                          <p className="measure mt-1 text-sm text-ink-soft">
                            <MoneyText>{r.detail}</MoneyText>
                          </p>
                          {r.subject && <OpenSubject subject={r.subject} category={r.category} />}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
