import { useState, type ReactNode } from 'react';
import { queryOptions, usePrefetchQuery, useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { clsx } from 'clsx';
import {
  emergencyFundStatus,
  HCSF_MAX_DEBT_RATIO_PCT,
  type AssetClass,
  type Locale,
} from '@badlen/shared';
import { api } from '../lib/api';
import { qk } from '../lib/queryKeys';
import { LoadError } from './LoadError';
import { useUiLocale } from '../lib/useUiLocale';
import { usePreference } from '../lib/preferences';
import { HintText, InfoDot } from './HoverCard';
import { Card } from './ui';
import { FAMILY_ICON, IconArrowRight, IconFamily, IconUncategorized } from './icons';
import { GhostBlock, useGhostBlock } from './ghost/GhostPage';
import { formatEur, formatNumber, formatPercent } from '../lib/format';
import { Money, MoneyText, usePrivacyFormat } from '../lib/privacy';
import { ASSET_CLASS_COLOR, assetClassLabel } from '../lib/assetClasses';
import type { AccountRow } from '../lib/accounts';
import { cushionCoverage, type CushionCoverage, type GoalsResponse } from '../lib/goals';
import { TodoList, useTodoItems } from './TodoCard';
import { deriveProfile, riskBand, STATUS_COLOR, targetWhy, type ProfileData } from '../lib/profile';

type Tone = 'positive' | 'negative' | 'neutral' | 'brand';

interface InsightCard {
  id: string;
  title: string;
  value: string;
  detail: string;
  tone: Tone;
  items?: {
    label: string;
    value: string;
    /** Set where the line stands for a category; see CategoryMark. */
    seedKey?: string | null;
    note?: string;
    noteHint?: string;
  }[];
}

/**
 * The drawing of a podium line that stands for a category, keyed by the seed key the API
 * sends beside the label, so a renamed category keeps its drawing. A category the reader
 * made has no key and takes the generic tag.
 */
function CategoryMark({ seedKey }: { seedKey?: string | null }) {
  const Icon =
    seedKey === 'uncategorized'
      ? IconUncategorized
      : ((seedKey ? FAMILY_ICON[seedKey] : undefined) ?? IconFamily);
  return <Icon aria-hidden width={16} height={16} className="text-ink-soft" />;
}

interface InsightsData {
  smicNetMonthly: number;
  cards: InsightCard[];
}

const TONE_VALUE: Record<Tone, string> = {
  positive: 'text-positive',
  negative: 'text-negative',
  neutral: 'text-ink',
  brand: 'text-brand',
};

// One renderable tile: an id for the hide/show toggle, a title and a body.
interface Item {
  id: string;
  title: string;
  body: ReactNode;
  /**
   * What the tile's figure is, for a tile whose figure is not self-explanatory. It hangs
   * off the title rather than sitting under the body: a tile is a few lines tall by
   * design, and a paragraph of explanation in it would be the tile.
   */
  info?: string;
}

function EyeIcon({ open }: { open: boolean }) {
  return (
    <svg
      width={15}
      height={15}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z" />
      <circle cx="12" cy="12" r="3" />
      {!open && <path d="m3 3 18 18" />}
    </svg>
  );
}

function Bar({ pct, color, title }: { pct: number; color: string; title?: string }) {
  return (
    <div className="h-2 overflow-hidden rounded-full bg-surface-2" title={title}>
      <div
        className="h-full rounded-full"
        style={{ width: `${Math.min(100, pct)}%`, background: color }}
      />
    </div>
  );
}

/**
 * What the emergency-fund tile says when it has no number to show, and it always says
 * which of these it is.
 *
 * A reader with no cushion is invited to state one. The tile never falls back to the
 * liquid cash it can see: that silent fallback answers 37,1 months where
 * /objectifs answers 24,7, and a figure nobody chose is worse than an
 * invitation on a tile that already links to the page where the choice is made. The
 * other three name what is missing, since the reader mends each in a different field of
 * that same page.
 */
function cushionPrompt(coverage: CushionCoverage | null): string {
  if (coverage === null) return 'emergencyFund.noCushion';
  if (coverage.funding.missing > 0) return 'emergencyFund.accountGone';
  if (coverage.funding.accounts.length === 0) return 'emergencyFund.noAccount';
  return 'emergencyFund.coveredUnknown';
}

const profileQuery = queryOptions({
  queryKey: qk.profile(),
  queryFn: () => api.get<ProfileData>('/profile'),
});
const goalsQuery = queryOptions({
  queryKey: qk.goals(),
  queryFn: () => api.get<GoalsResponse>('/goals'),
});
const accountsQuery = queryOptions({
  queryKey: qk.accounts(),
  queryFn: () => api.get<AccountRow[]>('/accounts'),
});
const insightsQuery = (lang: Locale) =>
  queryOptions({
    queryKey: qk.insights(lang),
    queryFn: () => api.get<InsightsData>(`/insights?lang=${lang}`),
  });

/** The grid's four answers, asked by a page beside its own instead of once the grid mounts. */
export function usePrefetchInsightsGrid() {
  const lang = useUiLocale();
  usePrefetchQuery(profileQuery);
  usePrefetchQuery(goalsQuery);
  usePrefetchQuery(accountsQuery);
  usePrefetchQuery(insightsQuery(lang));
}

// Builds the investor-profile tiles (risk, emergency fund, debt) so they live in
// the same personalizable grid as the headline figures.
function useProfileItems(): {
  items: Item[];
  complete: boolean;
  loaded: boolean;
  /** Still waiting on one of its three answers, as opposed to having given up on one. */
  pending: boolean;
} {
  const { t } = useTranslation('profile');
  const pf = usePrivacyFormat();
  const { data, isLoading: profileLoading } = useQuery(profileQuery);
  // The cushion and the accounts funding it, under the same keys /objectifs reads, so
  // saving a cushion there refreshes this tile with it and the emergency-fund figure
  // below is the very one that page shows.
  const { data: goals, isLoading: goalsLoading } = useQuery(goalsQuery);
  const { data: accounts, isLoading: accountsLoading } = useQuery(accountsQuery);
  const pending = profileLoading || goalsLoading || accountsLoading;
  if (!data || !goals || !accounts) return { items: [], complete: true, loaded: false, pending };

  const sit = data.situation ?? {};
  const band = riskBand(data.risk.score);
  const d = deriveProfile(data, sit);
  const items: Item[] = [];

  // Risk profile
  items.push({
    id: 'profile:risk',
    title: t('risk.title'),
    // What the score is made of, band by band. The reader asked to understand the
    // ranking and to tell whether their own choices are good ones; the first half of
    // that is arithmetic and is answered here in full, the second half is not the
    // product's to answer, so the text says which band suits whom rather than which
    // band is best. `riskBand` carries the same restraint in its colours.
    info: t('risk.info'),
    body: (
      <>
        {/* The band's name is text, so it wears the ink every other headline wears.
            Painted in `band.color` it takes an asset-class hue, and those are built
            to be vivid fills on a chart rather than ink. At 20px/600 the name is
            ordinary text under WCAG, so its floor is 4.5:1 and not 3, and forty-three
            of the ninety-six palette x band combinations sit under it, `--c-bonds` in
            ayu light at 2.08 being the worst. The ramp itself is not the problem: it
            is on the bar below, where 3:1 against the track is the right floor and the
            score beside it says the same thing in words.
            `riskBandInk.test.ts` measures both against index.css. */}
        <p className="font-display text-xl tracking-tight">
          {t(`risk.${band.key}`)} · {Math.round(data.risk.score)}/100
        </p>
        <Bar pct={data.risk.score} color={band.color} />
        <div className="flex flex-wrap gap-x-3 gap-y-1">
          {data.risk.byClass
            .filter((c) => c.pct >= 0.5)
            .map((c) => (
              <span key={c.assetClass} className="flex items-center gap-1.5 text-xs text-ink-soft">
                <span
                  className="inline-block h-2 w-2 rounded-full"
                  style={{
                    background: ASSET_CLASS_COLOR[c.assetClass as AssetClass] ?? 'var(--c-other)',
                  }}
                />
                {assetClassLabel(c.assetClass)} {formatPercent(c.pct, 0)}
              </span>
            ))}
        </div>
      </>
    ),
  });

  // Emergency fund. The months come from the account the reader linked to their cushion
  // and from the monthly cost they stated there, which is what /objectifs shows:
  // one question, one figure, and the same function producing it on both screens.
  const coverage = goals.cushion ? cushionCoverage(goals.cushion, accounts) : null;
  const covered = coverage?.covered ?? null;
  const status = covered === null ? null : emergencyFundStatus(covered, d.targetMonths);
  // Why this many months. Built by lib/profile so the Profile tab, which names the
  // same figure under the field that overrides it, says it the same way.
  const why = targetWhy((key, params = {}) => t(key, params), sit, d);
  items.push({
    // Tile ids are persisted in badlen:insights:hidden, so this one keeps its
    // original spelling: renaming it would unhide a tile the user hid.
    id: 'profile:matelas',
    title: t('emergencyFund.title'),
    body:
      coverage === null || covered === null || status === null ? (
        <Link
          to="/objectifs#matelas"
          className="inline-flex items-baseline gap-1.5 text-sm text-brand hover:underline"
        >
          {t(cushionPrompt(coverage))}
          <IconArrowRight aria-hidden width={12} height={12} className="shrink-0 self-center" />
        </Link>
      ) : (
        <>
          <p className="font-display text-xl tracking-tight">
            {/* Through the app's own formatter, as the cushion card does, so the two
                screens print one figure one way: 24,7 in French, 24.7 in English. */}
            {t('emergencyFund.covered', { months: formatNumber(covered, { maxDecimals: 1 }) })}
          </p>
          <Bar
            pct={(covered / d.targetMonths) * 100}
            color={STATUS_COLOR[status]}
            /* A native `title` is a hover bubble the browser draws, out of
               `TooltipCard`'s reach, so the string leaves here already masked. */
            title={pf.text(
              `${t('emergencyFund.held', { amount: formatEur(coverage.funding.funded) })} · ${t('emergencyFund.need', { amount: formatEur(coverage.monthlyExpenses) })}`,
            )}
          />
          <p className="text-xs text-ink-faint">
            <span className="font-medium" style={{ color: STATUS_COLOR[status] }}>
              {t(`emergencyFund.${status}`)}
            </span>
            {' · '}
            <HintText text={why}>
              {t('emergencyFund.targetShort', { months: d.targetMonths })}
            </HintText>
            {covered >= d.targetMonths * 1.5 &&
              ` · ${t('emergencyFund.multiple', { x: formatNumber(covered / d.targetMonths, { maxDecimals: 1 }) })}`}
          </p>
        </>
      ),
  });

  // Debt ratio (only when a loan payment exists). The ceiling is the HCSF's, read once:
  // the bar's length, the two colours and the verdict are four readings of one figure and
  // were four literals.
  const underCeiling = d.debtRatio !== null && d.debtRatio <= HCSF_MAX_DEBT_RATIO_PCT;
  if (data.loanMonthly > 0) {
    items.push({
      id: 'profile:debt',
      title: t('debt.title'),
      body:
        d.debtRatio === null ? (
          <p className="text-sm text-ink-soft">
            <Link to="/reglages" className="text-brand hover:underline">
              {t('debt.needIncomeLink')}
            </Link>
            {t('debt.needIncomePost')}
          </p>
        ) : (
          <>
            <p className="font-display text-xl tracking-tight">
              {t('debt.ratio', { ratio: formatNumber(d.debtRatio, { decimals: 1 }) })}
            </p>
            <Bar
              pct={(d.debtRatio / HCSF_MAX_DEBT_RATIO_PCT) * 100}
              color={underCeiling ? 'var(--positive)' : 'var(--negative)'}
            />
            <p className="text-xs text-ink-faint">
              <span
                className="font-medium"
                style={{ color: underCeiling ? 'var(--positive)' : 'var(--negative)' }}
              >
                {underCeiling ? t('debt.ok') : t('debt.high')}
              </span>
              {' · '}
              {t('debt.ref', { ratio: HCSF_MAX_DEBT_RATIO_PCT })}
            </p>
          </>
        ),
    });
  }

  return { items, complete: d.complete, loaded: true, pending: false };
}

/**
 * The classes that keep the last row of the grid full.
 *
 * The grid is five columns wide from 1700px, three below that, two below `lg` and one
 * below `md`, and the number of tiles is whatever the account happens to produce (ten,
 * on a complete one, which fills two rows of five), so a last row holding a single tile
 * beside two thirds of nothing is the ordinary case rather than the edge one. When that happens the last tile takes the whole row
 * instead: its figure is the same figure, drawn wider, which is honest in a way that
 * an invented eleventh tile would not be.
 *
 * Both widths are decided here, and the one-column width is restated at every step,
 * because a span set for three columns still applies at two unless something says
 * otherwise. The class names are written out in full: Tailwind reads the source
 * for literals and would never see a name this function assembled.
 */
const WIDE_SPAN = [
  'min-[1700px]:col-span-1',
  'min-[1700px]:col-span-5',
  'min-[1700px]:col-span-4',
  'min-[1700px]:col-span-3',
  'min-[1700px]:col-span-2',
];
function lastTileSpan(count: number): string {
  return clsx(
    WIDE_SPAN[count % 5],
    count % 3 === 1 && 'col-span-3',
    count % 2 === 1 ? 'max-lg:col-span-2' : 'max-lg:col-span-1',
    'max-md:col-span-1',
  );
}

/**
 * "14,6 mois de SMIC net" is the hidden gain divided by a public figure, so it gives the
 * amount back to within a few hundred euros. The sentence comes from the API in either
 * language, with no amount in it for `MoneyText` to find.
 */
function maskSmicMonths(text: string): string {
  return text.replace(
    /\d[\d.,\u202f\u00a0]*(?= (?:mois de SMIC|months of net minimum wage))/,
    '••',
  );
}

// The net worth tile repeats the figure the dashboard opens on, so it starts hidden.
const HIDDEN_BY_DEFAULT = ['net-worth'];

// Headline figures + investor-profile tiles in one personalizable grid. An
// optional title sits on the same row as the "personalize" toggle so it hugs the
// cards. Each tile can be hidden (persisted locally) via that toggle.
export function InsightsGrid({ title }: { title?: string }) {
  const { t } = useTranslation('analytics');
  const { t: tp } = useTranslation('profile');
  const { t: tw } = useTranslation('wealth');
  const [hidden, setHidden] = usePreference('hiddenTiles', HIDDEN_BY_DEFAULT);
  const [manage, setManage] = useState(false);
  // Insight titles/details are localized server side; pass the UI language and
  // refetch when it changes.
  const lang = useUiLocale();
  const { data, isError, isFetching, isLoading, refetch } = useQuery(insightsQuery(lang));
  const privacy = usePrivacyFormat();
  const profile = useProfileItems();
  const todo = useTodoItems();
  // The profile's three tiles are part of the grid too: drawn without them, the grid
  // grows a row the moment they land.
  const asGhost = useGhostBlock(isLoading || profile.pending);

  if (isError && !data)
    return <LoadError inline onRetry={() => void refetch()} retrying={isFetching} />;
  // The tiles drawn from the page's sample answer while this grid's own is on the wire:
  // the line below is 20px, the grid it stands for is several hundred.
  if (asGhost)
    return (
      <GhostBlock label={t('loading')}>
        <InsightsGrid title={title} />
      </GhostBlock>
    );
  if (isLoading || !data) return <p className="text-sm text-ink-faint">{t('loading')}</p>;

  // Insight figures mapped onto the shared tile shape.
  const figureItems: Item[] = data.cards.map((c) => ({
    id: c.id,
    title: c.title,
    body:
      c.items && c.items.length > 0 ? (
        <ul className="mt-1 flex flex-col gap-2">
          {c.items.map((it, i) => (
            <li key={i} className="flex items-center gap-2.5 text-sm">
              <span className="flex w-5 shrink-0 justify-center text-xs font-medium text-ink-soft">
                {c.id === 'top-category' ? <CategoryMark seedKey={it.seedKey} /> : i + 1}
              </span>
              <span className="tnum shrink-0 font-medium text-ink">
                {it.value.includes('\u20ac') ? <Money>{it.value}</Money> : it.value}
              </span>
              <span className="truncate text-ink-soft">{it.label}</span>
              {/* How many operations the line sums, when it sums more than one. Outside
                  the truncating span, so a long label eats into itself rather than into
                  the marker that qualifies its total, and short enough that it costs the
                  label almost nothing. Said in full to the tooltip and to a screen
                  reader, because "×18" is a shorthand and not a sentence. */}
              {it.note && (
                <span className="shrink-0 text-xs text-ink-faint tnum" title={it.noteHint}>
                  <span aria-hidden>{it.note}</span>
                  <span className="sr-only">{it.noteHint}</span>
                </span>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <>
          <p className={clsx('font-display text-3xl tracking-tight tnum', TONE_VALUE[c.tone])}>
            {c.value.includes('\u20ac') ? <Money>{c.value}</Money> : c.value}
          </p>
          <p className="text-sm text-ink-soft">
            <MoneyText>{privacy.hidden ? maskSmicMonths(c.detail) : c.detail}</MoneyText>
          </p>
        </>
      ),
  }));

  const todoItem: Item[] = todo
    ? [{ id: 'todo', title: tw('dashboard.todo.title'), body: <TodoList items={todo} /> }]
    : [];
  const allItems = [...todoItem, ...profile.items, ...figureItems];
  if (allItems.length === 0) {
    return (
      <Card className="animate-rise">
        <p className="py-6 text-sm text-ink-faint">{t('insights.empty')}</p>
      </Card>
    );
  }

  const hiddenSet = new Set(hidden);
  const toggle = (id: string) =>
    setHidden((h) => (h.includes(id) ? h.filter((x) => x !== id) : [...h, id]));
  const shown = manage ? allItems : allItems.filter((c) => !hiddenSet.has(c.id));
  const hiddenCount = allItems.filter((c) => hiddenSet.has(c.id)).length;
  const showHint = profile.loaded && !profile.complete;

  return (
    <div className="flex flex-col gap-3">
      <div className={clsx('flex items-center', title ? 'justify-between' : 'justify-end')}>
        {title && <h2 className="font-display text-lg tracking-tight">{title}</h2>}
        <button
          onClick={() => setManage((m) => !m)}
          className="flex items-center gap-1.5 text-xs text-ink-faint hover:text-ink pointer-coarse:min-h-9"
        >
          <EyeIcon open={!manage} />
          {manage
            ? t('insights.done')
            : hiddenCount > 0
              ? t('insights.customizeHidden', { count: hiddenCount })
              : t('insights.customize')}
        </button>
      </div>
      {showHint && (
        <p className="text-sm text-ink-soft">
          {tp('summary.hintPre')}
          <Link to="/reglages" className="font-medium text-brand hover:underline">
            {tp('summary.hintLink')}
          </Link>
          {tp('summary.hintPost')}
        </p>
      )}
      {shown.length === 0 ? (
        <Card className="animate-rise">
          <p className="py-6 text-sm text-ink-faint">{t('insights.allHidden')}</p>
        </Card>
      ) : (
        <div className="grid grid-cols-3 gap-5 max-lg:grid-cols-2 max-md:grid-cols-1 min-[1700px]:grid-cols-5">
          {shown.map((c, i) => {
            const isHidden = hiddenSet.has(c.id);
            return (
              <Card
                key={c.id}
                className={clsx(
                  // The tile lifts while one of its hints is open, and that is what
                  // makes the hint readable. `animate-rise` fills its last frame
                  // (`both`), so every tile keeps a transform for good and with it a
                  // permanent stacking context: a hover card inside a tile can only
                  // ever compete with that tile's own children, whatever its z-index,
                  // so the next tile in document order paints over the whole of it,
                  // card included. Raising the tile raises the card with it. Focus
                  // counts as well as hover: the trigger is focusable on purpose and
                  // the keyboard path opens the card the same way.
                  'animate-rise relative flex flex-col gap-2 hover:z-10 focus-within:z-10',
                  i === shown.length - 1 && lastTileSpan(shown.length),
                  // On the contents: `animate-rise` fills opacity 1 for good, which beats an
                  // opacity set on the tile itself. The toggle stays at full strength.
                  isHidden && '[&>:not(button)]:opacity-45',
                )}
              >
                {manage && (
                  <button
                    onClick={() => toggle(c.id)}
                    aria-label={isHidden ? t('insights.show') : t('insights.hide')}
                    title={isHidden ? t('insights.show') : t('insights.hide')}
                    className="absolute right-1.5 top-1.5 inline-flex size-9 items-center justify-center rounded text-ink-faint hover:bg-surface-2 hover:text-ink"
                  >
                    <EyeIcon open={!isHidden} />
                  </button>
                )}
                <p className="flex items-center gap-1 text-xs font-medium uppercase tracking-wider text-ink-faint">
                  {c.title}
                  {c.info && <InfoDot text={c.info} title={c.title} />}
                </p>
                {c.body}
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
