import type { ComponentType } from 'react';
import {
  IconDashboard,
  IconBudget,
  IconAward,
  IconLayers,
  IconTrend,
  IconFlag,
  IconTarget,
  IconPercent,
  IconCalculator,
  IconBook,
  IconTelescope,
  IconMilestone,
} from './icons';
import { ACCOUNTS_PATH, isAccountsAddress } from '../lib/wealthAddress';

/** One line of the sidebar. */
export interface NavEntry {
  to: string;
  labelKey?: string; // i18n key for fixed nav entries
  label?: string; // literal label (tools, from the registry)
  icon: ComponentType<{ width?: number; height?: number; className?: string }>;
  end?: boolean;
  /** Whether a route belongs to this entry, when its pages do not all sit under `to`. */
  matches?: (pathname: string) => boolean;
}
export interface NavSection {
  titleKey: string; // section header label, and the key its fold is remembered under
  items: NavEntry[];
}

/**
 * The sidebar, as data, so it can be asserted rather than only rendered:
 * `navigation.test.tsx` walks it and refuses two entries drawing the same icon. That is why
 * it lives here instead of inside `AppLayout`.
 *
 * One shape and one only: a title folds, an entry leads. Three groups, three verbs, and no
 * divider -- the titles are what separates. Every other arrangement the sidebar carried
 * (a lone entry that unfolded a level of its own, a headerless group behind a rule) asked
 * the reader to learn a second grammar for the same list.
 */
export const SECTIONS: NavSection[] = [
  {
    titleKey: 'nav.section.manage',
    items: [
      { to: '/', labelKey: 'nav.dashboard', icon: IconDashboard, end: true },
      {
        to: ACCOUNTS_PATH,
        labelKey: 'nav.accounts',
        icon: IconLayers,
        /* Each page of this section sits at the root under its own word, so a prefix
           match would leave the entry unmarked inside a PEA. */
        matches: isAccountsAddress,
      },
      { to: '/budget', labelKey: 'nav.budget', icon: IconBudget },
      { to: '/objectifs', labelKey: 'nav.goals', icon: IconFlag },
      { to: '/conseils', labelKey: 'nav.advice', icon: IconTarget },
    ],
  },
  {
    titleKey: 'nav.section.analyse',
    items: [
      { to: '/evolution', labelKey: 'nav.evolution', icon: IconTrend },
      { to: '/performance', labelKey: 'nav.performance', icon: IconAward },
      { to: '/frais', labelKey: 'nav.fees', icon: IconPercent },
      { to: '/projections', labelKey: 'nav.projections', icon: IconTelescope },
      { to: '/parcours', labelKey: 'nav.journey', icon: IconMilestone },
    ],
  },
  // Progression is not listed here: the progress block at the top of the sidebar is the
  // way in.
  {
    titleKey: 'nav.section.understand',
    items: [
      { to: '/apprendre', labelKey: 'nav.learn', icon: IconBook },
      { to: '/outils', labelKey: 'nav.tools', icon: IconCalculator },
    ],
  },
];
