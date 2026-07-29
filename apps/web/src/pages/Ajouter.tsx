import type { ComponentType, ReactElement } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Link, Navigate, useParams, useNavigate, useSearchParams } from 'react-router-dom';
import { api } from '../lib/api';
import {
  AddManualCard,
  AddCryptoCard,
  AddCryptoWalletCard,
  AddEtfCard,
  AddObjectCard,
  type AccountRow,
} from '../components/AccountsManager';
import { PropertyEditDialog } from './Immobilier';
import { Card } from '../components/ui';
import {
  IconLayers,
  IconArchive,
  IconTrend,
  IconTrendDown,
  IconAward,
  IconLineChart,
  IconGrid,
  IconHome,
  IconPie,
  IconBudget,
  IconFlag,
  IconTarget,
  IconTimer,
  IconWallet,
  IconCoins,
} from '../components/icons';

type IconType = ComponentType<{ width?: number; height?: number }>;

// Every wealth category the hub can add. `to` is the destination (a sub-page under
// /ajouter, or the real-estate deep link); `todo` marks categories not built yet.
interface Category {
  key: string;
  icon: IconType;
  to?: string;
  todo?: boolean;
}

/**
 * The hub is split by what you are actually creating, because the two are not
 * the same act: a container (an account you open once) versus a line inside one
 * (a fund, a coin, added and re-added over time). Physical assets sit apart:
 * each one is its own sheet, there is no container to fill.
 */
interface Group {
  key: 'accounts' | 'lines' | 'assets';
  items: Category[];
}

const GROUPS: Group[] = [
  {
    key: 'accounts',
    items: [
      { key: 'courant', icon: IconLayers, to: '/ajouter/courant' },
      { key: 'epargne', icon: IconArchive, to: '/ajouter/epargne' },
      { key: 'pea', icon: IconTrend, to: '/ajouter/pea' },
      { key: 'av', icon: IconAward, to: '/ajouter/av' },
      { key: 'cto', icon: IconLineChart, to: '/ajouter/cto' },
      { key: 'cryptoWallet', icon: IconWallet, to: '/ajouter/crypto-wallet' },
      { key: 'crowdlending', icon: IconBudget, to: '/ajouter/crowdlending' },
      { key: 'emprunt', icon: IconTrendDown, to: '/ajouter/emprunt' },
      { key: 'epargneSalariale', icon: IconFlag, todo: true },
      { key: 'startups', icon: IconTarget, todo: true },
    ],
  },
  {
    key: 'lines',
    items: [
      { key: 'titres', icon: IconGrid, to: '/ajouter/titres' },
      { key: 'crypto', icon: IconCoins, to: '/ajouter/crypto' },
    ],
  },
  {
    key: 'assets',
    items: [
      { key: 'immobilier', icon: IconHome, to: '/ajouter/immobilier' },
      { key: 'scpi', icon: IconPie, to: '/ajouter/scpi' },
      { key: 'metaux', icon: IconAward, to: '/ajouter/metaux' },
      { key: 'exotique', icon: IconTimer, to: '/ajouter/exotique' },
    ],
  },
];

// Manual-account categories preset the account type; the rest use a dedicated form.
const MANUAL_TYPE: Record<string, string> = {
  courant: 'checking',
  epargne: 'savings',
  pea: 'pea',
  av: 'av',
  cto: 'cto',
  crowdlending: 'crowdlending',
  emprunt: 'loan',
};

/** "Complete my wealth": a hub of category tiles, each routing to the right form.
 * Kept out of the viewing dashboards so adding data is a focused flow of its own. */
export function Ajouter() {
  const { kind } = useParams();
  const { t } = useTranslation('wealth');
  const navigate = useNavigate();
  const qc = useQueryClient();
  // Deep link from an account row: preselect that account in the line forms.
  const [params] = useSearchParams();
  const presetAccountId = params.get('account') ?? undefined;
  const { data: accounts } = useQuery({
    queryKey: ['accounts'],
    queryFn: () => api.get<AccountRow[]>('/accounts'),
  });
  const invalidate = () => {
    for (const key of [
      'accounts',
      'dashboard',
      'real-estate',
      'positions',
      'analytics',
      'insights',
    ]) {
      void qc.invalidateQueries({ queryKey: [key] });
    }
  };

  // Sub-page: render the form for the chosen category.
  if (kind) {
    let form: ReactElement | null = null;
    if (MANUAL_TYPE[kind])
      form = <AddManualCard onDone={invalidate} presetType={MANUAL_TYPE[kind]} />;
    else if (kind === 'titres')
      form = (
        <AddEtfCard
          accounts={accounts ?? []}
          onDone={invalidate}
          presetAccountId={presetAccountId}
        />
      );
    else if (kind === 'crypto-wallet') form = <AddCryptoWalletCard onDone={invalidate} />;
    else if (kind === 'crypto')
      form = (
        <AddCryptoCard
          accounts={accounts ?? []}
          onDone={invalidate}
          presetAccountId={presetAccountId}
        />
      );
    else if (kind === 'metaux' || kind === 'exotique')
      form = (
        <AddObjectCard
          onDone={invalidate}
          presetCategory={kind === 'metaux' ? 'metaux' : 'montres'}
        />
      );
    else if (kind === 'immobilier' || kind === 'scpi')
      form = (
        <PropertyEditDialog
          inline
          property={null}
          presetKind={kind === 'scpi' ? 'scpi' : undefined}
          onSaved={invalidate}
          onClose={() => navigate('/ajouter')}
        />
      );
    if (!form) return <Navigate to="/ajouter" replace />;
    const tileKey = kind === 'crypto-wallet' ? 'cryptoWallet' : kind;
    return (
      <div className="flex w-full flex-col gap-5">
        <Link to="/ajouter" className="text-sm text-ink-faint hover:text-ink">
          {t('add.backToHub')}
        </Link>
        <div>
          <h1 className="font-display text-2xl tracking-tight">
            {t(`add.tiles.${tileKey}.title`)}
          </h1>
          <p className="mt-1 text-sm text-ink-soft">{t(`add.tiles.${tileKey}.subtitle`)}</p>
        </div>
        {form}
      </div>
    );
  }

  // Hub: category tiles, grouped by what they create.
  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-8">
      <header>
        <h1 className="font-display text-2xl tracking-tight">{t('add.title')}</h1>
        <p className="mt-1 text-sm text-ink-soft">{t('add.subtitle')}</p>
      </header>

      {GROUPS.map((group) => (
        <section key={group.key} className="flex flex-col gap-4">
          <div className="border-b border-line pb-2">
            <h2 className="font-display text-lg tracking-tight">
              {t(`add.groups.${group.key}.title`)}
            </h2>
            <p className="mt-0.5 text-xs text-ink-faint">{t(`add.groups.${group.key}.subtitle`)}</p>
          </div>
          <div className="grid grid-cols-3 gap-4 max-lg:grid-cols-2 max-sm:grid-cols-1">
            {group.items.map(({ key, icon: Icon, to, todo }) => {
              const inner = (
                <>
                  <span
                    className={`grid h-11 w-11 shrink-0 place-items-center rounded-[var(--radius-sm)] ${
                      todo ? 'bg-surface-2 text-ink-faint' : 'bg-brand-soft text-brand'
                    }`}
                  >
                    <Icon width={22} height={22} />
                  </span>
                  <div className="min-w-0">
                    <h3 className="flex items-center gap-2 font-display text-base tracking-tight">
                      {t(`add.tiles.${key}.title`)}
                      {todo && (
                        <span className="rounded-full bg-surface-2 px-2 py-0.5 text-[10px] font-medium uppercase tracking-wider text-ink-faint">
                          {t('add.todo')}
                        </span>
                      )}
                    </h3>
                    <p className="mt-0.5 text-xs text-ink-soft">{t(`add.tiles.${key}.subtitle`)}</p>
                  </div>
                </>
              );
              const cls = 'flex items-start gap-3 rounded-card border border-line bg-surface p-4';
              return todo ? (
                <div key={key} className={`${cls} opacity-60`} aria-disabled>
                  {inner}
                </div>
              ) : (
                <Link
                  key={key}
                  to={to!}
                  className={`${cls} transition-colors hover:border-line-strong hover:bg-surface-2`}
                >
                  {inner}
                </Link>
              );
            })}
          </div>
        </section>
      ))}

      <Card className="animate-rise">
        <p className="text-sm text-ink-soft">{t('add.importNote')}</p>
      </Card>
    </div>
  );
}
