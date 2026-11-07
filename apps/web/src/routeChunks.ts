import { ACCOUNT_CATEGORIES } from '@badlen/shared';
import { ACCOUNTS_LINES_KEY, ACCOUNTS_OPERATIONS_KEY } from './lib/wealthAddress';

/** Each protected page's chunk: `App.tsx` builds its `lazy` routes from these. */
export const pages = {
  Dashboard: () => import('./pages/Dashboard'),
  Settings: () => import('./pages/Settings'),
  Budget: () => import('./pages/Budget'),
  Accounts: () => import('./pages/Accounts'),
  Add: () => import('./pages/Add'),
  Tools: () => import('./pages/Tools'),
  Evolution: () => import('./pages/Evolution'),
  Performance: () => import('./pages/Performance'),
  Projections: () => import('./pages/Projections'),
  Journey: () => import('./pages/Journey'),
  Advice: () => import('./pages/Advice'),
  Goals: () => import('./pages/Goals'),
  RealEstate: () => import('./pages/RealEstate'),
  Fees: () => import('./pages/Fees'),
  Learn: () => import('./pages/Learn'),
  Progression: () => import('./pages/Progression'),
};

type Page = keyof typeof pages;

/** The page an address's first segment mounts, as App.tsx routes it. */
const byFirstSegment: Record<string, Page> = {
  ...Object.fromEntries(ACCOUNT_CATEGORIES.map((key) => [key, 'Accounts' as const])),
  '': 'Dashboard',
  conseils: 'Advice',
  objectifs: 'Goals',
  frais: 'Fees',
  patrimoine: 'Accounts',
  [ACCOUNTS_OPERATIONS_KEY]: 'Accounts',
  [ACCOUNTS_LINES_KEY]: 'Accounts',
  immobilier: 'RealEstate',
  ajouter: 'Add',
  budget: 'Budget',
  evolution: 'Evolution',
  performance: 'Performance',
  projections: 'Projections',
  parcours: 'Journey',
  outils: 'Tools',
  apprendre: 'Learn',
  progression: 'Progression',
  reglages: 'Settings',
};

/**
 * Starts fetching the chunk of the page at `pathname`, so it travels beside `/auth/me`
 * rather than after it. A failure is the route's own `lazy` to meet and report.
 */
export function preloadRoute(pathname: string): void {
  const [, first = '', second] = pathname.split('/');
  const page = second === 'compte' ? 'Accounts' : byFirstSegment[first];
  // hasOwn: /constructor would otherwise name a member every object inherits.
  if (page && Object.hasOwn(pages, page)) pages[page]().catch(() => {});
}
