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
} from './icons';
import { ACCOUNTS_PATH, isAccountsAddress } from './accounts/categories';
import { WealthCategories } from './WealthCategories';

/**
 * An entry that opens a level of its own: the list drawn under it, and the keys naming
 * the handle that folds it. The fold is remembered in the map the section headers use.
 */
interface NavNesting {
  foldKey: string;
  expandLabelKey: string;
  collapseLabelKey: string;
  List: ComponentType<{ onNavigate?: () => void }>;
}

/** One line of the sidebar. */
export interface NavEntry {
  to: string;
  labelKey?: string; // i18n key for fixed nav entries
  label?: string; // literal label (tools, from the registry)
  icon: ComponentType<{ width?: number; height?: number; className?: string }>;
  end?: boolean;
  /** Whether a route belongs to this entry, when its pages do not all sit under `to`. */
  matches?: (pathname: string) => boolean;
  nested?: NavNesting;
}
export interface NavSection {
  titleKey?: string; // section header label; omit for a headerless (divided) group
  items: NavEntry[];
  collapsible?: boolean; // section header toggles its items open/closed
  defaultCollapsed?: boolean; // start folded (only meaningful when collapsible)
  separator?: boolean; // draw a divider above the section (sets it apart, e.g. tools/learning vs data)
}

/**
 * The sidebar, as data, so it can be asserted rather than only rendered:
 * `navigation.test.ts` walks it and refuses two entries drawing the same icon. That is why
 * it lives here instead of inside `AppLayout`.
 */
export const SECTIONS: NavSection[] = [
  {
    titleKey: 'nav.section.current',
    /* Folding the section the reader landed on can never hide the page they are on: a
       section holding the current route is drawn open whatever the stored state says. */
    collapsible: true,
    items: [
      { to: '/', labelKey: 'nav.dashboard', icon: IconDashboard, end: true },
      { to: '/conseils', labelKey: 'nav.advice', icon: IconTarget },
      // "What am I aiming at" belongs beside "where do I stand" rather than under
      // wealth: a goal is not something the reader owns, it is what they are putting
      // what they own toward.
      { to: '/objectifs', labelKey: 'nav.goals', icon: IconFlag },
      // Beside the goal, the month it is fed out of: one intention read at two ranges,
      // what the reader is aiming at and whether this month is going the way that needs.
      { to: '/budget', labelKey: 'nav.budget', icon: IconBudget },
    ],
  },
  /**
   * Exactly the things the reader owns, and nothing else: an entry belongs here when it
   * answers "what do I have", and in ANALYSE below when it answers "what is it doing" or
   * "what does it cost me". That rule is why Frais sits down there.
   *
   * One entry, and a divider rather than a header: the categories hang under the entry
   * itself (`AppLayout`), and a header over one entry is a word spent twice.
   */
  {
    separator: true,
    items: [
      {
        to: ACCOUNTS_PATH,
        labelKey: 'nav.section.wealth',
        icon: IconLayers,
        /* Each page of this section sits at the root under its own word, so a prefix
           match would leave the entry unmarked, and its categories folded, inside a PEA. */
        matches: isAccountsAddress,
        nested: {
          foldKey: 'nav.entry.wealth',
          expandLabelKey: 'menu.expandWealth',
          collapseLabelKey: 'menu.collapseWealth',
          List: WealthCategories,
        },
      },
    ],
  },
  {
    titleKey: 'nav.section.analysis',
    collapsible: true,
    items: [
      { to: '/evolution', labelKey: 'nav.evolution', icon: IconTrend },
      { to: '/performance', labelKey: 'nav.performance', icon: IconAward },
      { to: '/frais', labelKey: 'nav.fees', icon: IconPercent },
      { to: '/projections', labelKey: 'nav.projections', icon: IconTelescope },
    ],
  },
  // Set apart from the user's own data (divider, no header): tools and learning,
  // not their figures. Progression is not listed here: the progress block at the
  // top of the sidebar is the way in.
  {
    separator: true,
    items: [
      { to: '/apprendre', labelKey: 'nav.learn', icon: IconBook },
      { to: '/outils', labelKey: 'nav.tools', icon: IconCalculator },
    ],
  },
];
