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
import { ACCOUNTS_PATH } from './accounts/categories';

/** One line of the sidebar. Not exported: the sections below are what callers read. */
interface NavEntry {
  to: string;
  labelKey?: string; // i18n key for fixed nav entries
  label?: string; // literal label (tools, from the registry)
  icon: ComponentType<{ width?: number; height?: number; className?: string }>;
  end?: boolean;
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
 * `navigation.test.ts` walks it and refuses two entries drawing the same icon.
 * That is why this list lives here instead of inside `AppLayout`: an icon reused by
 * the next page added reddens the gate instead of reaching a reader's screen.
 */
export const SECTIONS: NavSection[] = [
  {
    titleKey: 'nav.section.current',
    /* Every named group folds, and this one was the exception without an argument for
       it. What made it look dangerous -- this is where the reader lands -- is answered
       one level down: a section holding the current route is drawn open whatever the
       stored state says, so folding this one can never hide the page you are on. */
    collapsible: true,
    items: [
      { to: '/', labelKey: 'nav.dashboard', icon: IconDashboard, end: true },
      { to: '/conseils', labelKey: 'nav.advice', icon: IconTarget },
      // "What am I aiming at" belongs beside "where do I stand" rather than under
      // wealth: a goal is not something the reader owns, it is what they are putting
      // what they own toward.
      { to: '/objectifs', labelKey: 'nav.goals', icon: IconFlag },
      // And beside the goal, the month it is fed out of. Budget had a section of its own,
      // QUOTIDIEN, which held it and the ledger of operations; that ledger is an entry of
      // a tab of that screen now, and a section header over one link is noise. The two
      // are one intention read at two ranges: what the reader is aiming at, and whether
      // this month is going the way that needs.
      { to: '/budget', labelKey: 'nav.budget', icon: IconBudget },
    ],
  },
  /**
   * Exactly the things the reader owns, and nothing else: an entry belongs here when it
   * answers "what do I have", and in ANALYSE below when it answers "what is it doing" or
   * "what does it cost me". That rule is why Frais sits down there -- a fee is not
   * something you own.
   *
   * One entry, and a divider rather than a header. It was a header reading "Patrimoine"
   * over two entries, Comptes and Immobilier, and the second was a category of the
   * first: every property is an account filed under `immobilier`. So the header became
   * the entry, the entry is called Patrimoine, and the categories -- real estate among
   * them -- hang under it (`AppLayout`). A header over one entry is a word spent twice.
   */
  {
    separator: true,
    items: [{ to: ACCOUNTS_PATH, labelKey: 'nav.section.wealth', icon: IconLayers }],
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
