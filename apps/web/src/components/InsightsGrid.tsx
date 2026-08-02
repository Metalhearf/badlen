import { useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { clsx } from 'clsx';
import type { AssetClass } from '@badlen/shared';
import { api } from '../lib/api';
import { usePreference } from '../lib/preferences';
import { HintText } from './HoverCard';
import { Card } from './ui';
import { formatEur, formatPercent } from '../lib/format';
import { Money, MoneyText } from '../lib/privacy';
import { ASSET_CLASS_COLOR, assetClassLabel } from '../lib/assetClasses';
import { deriveProfile, riskBand, STATUS_COLOR, targetWhy, type ProfileData } from '../lib/profile';

type Tone = 'positive' | 'negative' | 'neutral' | 'brand';

interface InsightCard {
  id: string;
  title: string;
  value: string;
  detail: string;
  tone: Tone;
  items?: { label: string; value: string }[];
}

const MEDALS = ['🥇', '🥈', '🥉'];

// A fitting emoji per spending category, keyed by the category name the API
// returns (stored data, not identifiers); falls back to 💸.
//
// The breakdown answers with top-level categories, so these are the parents of the
// default tree. The flat names underneath them are the ones an older account still
// carries: they are its data, this podium is where the reader meets it, and dropping
// them would have left every line of such an account on the fallback.
const CATEGORY_EMOJI: Record<string, string> = {
  'Abonnements et téléphonie': '📶',
  'Auto et moto': '🚗',
  'Cadeaux et solidarité': '🎁',
  'Éducation et famille': '🎓',
  'Emprunts hors immobilier': '🏦',
  'Frais professionnels': '💼',
  'Impôts et taxes': '🧾',
  Logement: '🏠',
  'Loisirs et sorties': '🎉',
  Numérique: '💻',
  Santé: '💊',
  'Services financiers et professionnels': '🏛️',
  'Vie quotidienne': '🛒',
  'Voyages et transports': '✈️',
  Revenus: '💰',
  'Revenus du patrimoine': '🏡',
  Remboursements: '↩️',
  'Épargne et placements': '📈',
  'Mouvements internes': '🔁',
  // Not a category of the tree: the breakdown names the operations filed nowhere
  // under this, and nothing is ever seeded under it.
  'Non catégorisé': '📦',
  // The ten flat names, and the four the categorization used to invent.
  Alimentation: '🛒',
  Transport: '🚗',
  Loisirs: '🎉',
  Abonnements: '📺',
  'Impôts & taxes': '🧾',
  'Épargne & investissement': '📈',
  Informatique: '💻',
  Restauration: '🍽️',
  Achats: '🛍️',
  Retraits: '💶',
  'Vie commune': '👥',
  'Virements internes': '🔁',
  Autre: '📦',
};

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

// Builds the investor-profile tiles (risk, emergency fund, debt) so they live in
// the same personalizable grid as the headline figures.
function useProfileItems(): { items: Item[]; complete: boolean; loaded: boolean } {
  const { t } = useTranslation('profile');
  const { data } = useQuery({
    queryKey: ['profile'],
    queryFn: () => api.get<ProfileData>('/profile'),
  });
  if (!data) return { items: [], complete: true, loaded: false };

  const sit = data.situation ?? {};
  const band = riskBand(data.risk.score);
  const d = deriveProfile(data, sit);
  const items: Item[] = [];

  // Risk profile
  items.push({
    id: 'profile:risk',
    title: t('risk.title'),
    body: (
      <>
        <p className="font-display text-xl tracking-tight" style={{ color: band.color }}>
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

  // Emergency fund
  const barTitle = `${t('emergencyFund.cash', { amount: formatEur(data.cash) })} · ${t('emergencyFund.need', { amount: formatEur(d.monthlyNeed) })}`;
  // Why this many months. Built by lib/profile so the Profile tab, which names the
  // same figure under the field that overrides it, says it the same way.
  const why = targetWhy(t, sit, d);
  items.push({
    // Tile ids are persisted in badlen:insights:hidden, so this one keeps its
    // original spelling: renaming it would unhide a tile the user hid.
    id: 'profile:matelas',
    title: t('emergencyFund.title'),
    body:
      d.covered === null ? (
        <Link to="/reglages" className="text-sm text-brand hover:underline">
          {t('emergencyFund.coveredUnknown')}
        </Link>
      ) : (
        <>
          <p className="font-display text-xl tracking-tight">
            {t('emergencyFund.covered', { months: d.covered.toFixed(1) })}
          </p>
          <Bar
            pct={(d.covered / d.targetMonths) * 100}
            color={STATUS_COLOR[d.emergencyFundStatus!]}
            title={barTitle}
          />
          <p className="text-xs text-ink-faint">
            <span className="font-medium" style={{ color: STATUS_COLOR[d.emergencyFundStatus!] }}>
              {t(`emergencyFund.${d.emergencyFundStatus}`)}
            </span>
            {' · '}
            <HintText text={why}>
              {t('emergencyFund.targetShort', { months: d.targetMonths })}
            </HintText>
            {d.covered >= d.targetMonths * 1.5 &&
              ` · ${t('emergencyFund.multiple', { x: (d.covered / d.targetMonths).toFixed(1) })}`}
          </p>
        </>
      ),
  });

  // Debt ratio (only when a loan payment exists)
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
            <p className="font-display text-xl tracking-tight tnum">
              {t('debt.ratio', { ratio: d.debtRatio.toFixed(1) })}
            </p>
            <Bar
              pct={(d.debtRatio / 35) * 100}
              color={d.debtRatio <= 35 ? 'var(--positive)' : 'var(--negative)'}
            />
            <p className="text-xs text-ink-faint">
              <span
                className="font-medium"
                style={{ color: d.debtRatio <= 35 ? 'var(--positive)' : 'var(--negative)' }}
              >
                {d.debtRatio <= 35 ? t('debt.ok') : t('debt.high')}
              </span>
              {' · '}
              {t('debt.ref')}
            </p>
          </>
        ),
    });
  }

  return { items, complete: d.complete, loaded: true };
}

// Headline figures + investor-profile tiles in one personalizable grid. An
// optional title sits on the same row as the "personalize" toggle so it hugs the
// cards. Each tile can be hidden (persisted locally) via that toggle.
export function InsightsGrid({ title }: { title?: string }) {
  const { t, i18n } = useTranslation('analytics');
  const { t: tp } = useTranslation('profile');
  const [hidden, setHidden] = usePreference('hiddenTiles', [] as string[]);
  const [manage, setManage] = useState(false);
  // Insight titles/details are localized server side; pass the UI language and
  // refetch when it changes.
  const lang = i18n.language?.startsWith('en') ? 'en' : 'fr';
  const { data, isLoading } = useQuery({
    queryKey: ['insights', lang],
    queryFn: () => api.get<InsightsData>(`/insights?lang=${lang}`),
  });
  const profile = useProfileItems();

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
              <span className="w-5 shrink-0 text-center text-base leading-none">
                {c.id === 'top-category'
                  ? (CATEGORY_EMOJI[it.label] ?? '💸')
                  : (MEDALS[i] ?? `${i + 1}`)}
              </span>
              <span className="tnum shrink-0 font-medium text-ink">
                {it.value.includes('\u20ac') ? <Money>{it.value}</Money> : it.value}
              </span>
              <span className="truncate text-ink-soft">{it.label}</span>
            </li>
          ))}
        </ul>
      ) : (
        <>
          <p className={clsx('font-display text-3xl tracking-tight tnum', TONE_VALUE[c.tone])}>
            {c.value.includes('\u20ac') ? <Money>{c.value}</Money> : c.value}
          </p>
          <p className="text-sm text-ink-soft">
            <MoneyText>{c.detail}</MoneyText>
          </p>
        </>
      ),
  }));

  const allItems = [...profile.items, ...figureItems];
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
          className="flex items-center gap-1.5 text-xs text-ink-faint hover:text-ink"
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
        <div className="grid grid-cols-3 gap-5 max-lg:grid-cols-2 max-md:grid-cols-1">
          {shown.map((c) => {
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
                  isHidden && 'opacity-45',
                )}
              >
                {manage && (
                  <button
                    onClick={() => toggle(c.id)}
                    aria-label={isHidden ? t('insights.show') : t('insights.hide')}
                    title={isHidden ? t('insights.show') : t('insights.hide')}
                    className="absolute right-3 top-3 rounded p-1 text-ink-faint hover:bg-surface-2 hover:text-ink"
                  >
                    <EyeIcon open={!isHidden} />
                  </button>
                )}
                <p className="text-xs font-medium uppercase tracking-wider text-ink-faint">
                  {c.title}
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
