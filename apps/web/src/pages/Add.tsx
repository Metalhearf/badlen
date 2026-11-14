import type { ComponentType, ReactElement } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Link, Navigate, useParams, useNavigate, useSearchParams } from 'react-router';
import { api } from '../lib/api';
import { qk } from '../lib/queryKeys';
import { invalidateWealth } from '../lib/invalidate';
import type { AccountRow } from '../lib/accounts';
import { AddManualCard } from '../components/add/AddManualCard';
import { AddCryptoCard } from '../components/add/AddCryptoCard';
import { AddCryptoWalletCard } from '../components/add/AddCryptoWalletCard';
import { AddEtfCard } from '../components/add/AddEtfCard';
import { AddObjectCard } from '../components/add/AddObjectCard';
import { ImportStatementCard } from '../components/add/ImportStatementCard';
import { PropertyEditDialog } from './realEstate/PropertyEditDialog';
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
  IconFileUp,
} from '../components/icons';

type IconType = ComponentType<{ width?: number; height?: number }>;

/**
 * Every wealth category the hub can add. `id` is the English identity (locale key, form
 * selection); `slug` is the French segment of /ajouter/:kind, user-visible and bookmarked,
 * so it stays French on purpose. `todo` marks categories not built yet.
 */
interface Category {
  id: string;
  slug?: string;
  icon: IconType;
  todo?: boolean;
}

/**
 * The hub is split by what is actually being created, because the two are not the same
 * act: a container opened once, against a line inside one, added and re-added over time.
 * Physical assets sit apart, each being its own sheet with no container to fill.
 */
interface Group {
  key: 'accounts' | 'lines' | 'assets';
  items: Category[];
}

const GROUPS: Group[] = [
  {
    key: 'accounts',
    items: [
      { id: 'checking', slug: 'courant', icon: IconLayers },
      { id: 'savings', slug: 'epargne', icon: IconArchive },
      { id: 'pea', slug: 'pea', icon: IconTrend },
      { id: 'av', slug: 'av', icon: IconAward },
      { id: 'cto', slug: 'cto', icon: IconLineChart },
      { id: 'cryptoWallet', slug: 'crypto-wallet', icon: IconWallet },
      { id: 'crowdlending', slug: 'crowdlending', icon: IconBudget },
      { id: 'loan', slug: 'emprunt', icon: IconTrendDown },
      { id: 'employeeSavings', icon: IconFlag, todo: true },
      { id: 'startups', icon: IconTarget, todo: true },
    ],
  },
  {
    key: 'lines',
    items: [
      { id: 'securities', slug: 'titres', icon: IconGrid },
      { id: 'crypto', slug: 'crypto', icon: IconCoins },
      { id: 'statement', slug: 'releve', icon: IconFileUp },
    ],
  },
  {
    key: 'assets',
    items: [
      { id: 'realEstate', slug: 'immobilier', icon: IconHome },
      { id: 'scpi', slug: 'scpi', icon: IconPie },
      { id: 'metals', slug: 'metaux', icon: IconAward },
      { id: 'exotic', slug: 'exotique', icon: IconTimer },
    ],
  },
];

const TILES = GROUPS.flatMap((g) => g.items);

// Manual-account categories preset the account type; the rest use a dedicated form.
const MANUAL_TYPE: Record<string, string> = {
  checking: 'checking',
  savings: 'savings',
  pea: 'pea',
  av: 'av',
  cto: 'cto',
  crowdlending: 'crowdlending',
  loan: 'loan',
};

/** "Complete your wealth": a hub of category tiles, each routing to the right form.
 * Kept out of the viewing dashboards so adding data is a focused flow of its own. */
export function Add() {
  const { kind } = useParams();
  const { t } = useTranslation('wealth');
  const navigate = useNavigate();
  const qc = useQueryClient();
  // Deep link from an account row: preselect that account in the line forms.
  const [params] = useSearchParams();
  const presetAccountId = params.get('account') ?? undefined;
  const { data: accounts } = useQuery({
    queryKey: qk.accounts(),
    queryFn: () => api.get<AccountRow[]>('/accounts'),
  });
  const invalidate = () => invalidateWealth(qc);

  // Sub-page: the :kind param is a tile slug, so resolve it back to the tile id.
  if (kind) {
    const tile = TILES.find((x) => x.slug === kind);
    let form: ReactElement | null = null;
    if (tile && MANUAL_TYPE[tile.id])
      form = <AddManualCard onDone={invalidate} presetType={MANUAL_TYPE[tile.id]} />;
    else if (tile?.id === 'securities')
      form = (
        // The list itself and not `accounts ?? []`: an empty array is a reader who owns
        // no securities account, and the card has a notice for that one. It must not be
        // shown the same thing while the answer is still on the wire.
        <AddEtfCard accounts={accounts} onDone={invalidate} presetAccountId={presetAccountId} />
      );
    else if (tile?.id === 'statement')
      form = <ImportStatementCard accounts={accounts} presetAccountId={presetAccountId} />;
    else if (tile?.id === 'cryptoWallet') form = <AddCryptoWalletCard onDone={invalidate} />;
    else if (tile?.id === 'crypto')
      form = (
        <AddCryptoCard accounts={accounts} onDone={invalidate} presetAccountId={presetAccountId} />
      );
    else if (tile?.id === 'metals' || tile?.id === 'exotic')
      form = (
        <AddObjectCard
          onDone={invalidate}
          // 'metaux' / 'montres' are stored category values, not identifiers.
          presetCategory={tile.id === 'metals' ? 'metaux' : 'montres'}
        />
      );
    else if (tile?.id === 'realEstate' || tile?.id === 'scpi')
      form = (
        <PropertyEditDialog
          inline
          property={null}
          presetKind={tile.id === 'scpi' ? 'scpi' : undefined}
          onSaved={invalidate}
          onClose={() => navigate('/ajouter')}
        />
      );
    if (!form || !tile) return <Navigate to="/ajouter" replace />;
    return (
      <div className="flex w-full flex-col gap-5">
        <Link
          to="/ajouter"
          className="inline-flex items-center self-start text-sm text-ink-faint hover:text-ink pointer-coarse:min-h-9"
        >
          {t('add.backToHub')}
        </Link>
        <div>
          <h1 className="font-display text-2xl tracking-tight">
            {t(`add.tiles.${tile.id}.title`)}
          </h1>
          <p className="mt-1 text-sm text-ink-soft">{t(`add.tiles.${tile.id}.subtitle`)}</p>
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
            {group.items.map(({ id, slug, icon: Icon, todo }) => {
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
                      {t(`add.tiles.${id}.title`)}
                      {todo && (
                        <span className="rounded-full bg-surface-2 px-2 py-0.5 text-[10px] max-md:text-xs font-medium uppercase tracking-wider text-ink-faint">
                          {t('add.todo')}
                        </span>
                      )}
                    </h3>
                    <p className="mt-0.5 text-xs text-ink-soft">{t(`add.tiles.${id}.subtitle`)}</p>
                  </div>
                </>
              );
              const cls = 'flex items-start gap-3 rounded-card border border-line bg-surface p-4';
              return todo ? (
                <div key={id} className={`${cls} opacity-60`} aria-disabled>
                  {inner}
                </div>
              ) : (
                <Link
                  key={id}
                  to={`/ajouter/${slug!}`}
                  className={`${cls} transition-colors hover:bg-surface-2`}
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
