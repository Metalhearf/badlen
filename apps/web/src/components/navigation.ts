import type { ComponentType } from 'react';
import {
  IconDashboard,
  IconBudget,
  IconAward,
  IconLayers,
  IconTrend,
  IconFlag,
  IconTarget,
  IconHome,
  IconPercent,
  IconCalculator,
  IconBook,
  IconTelescope,
} from './icons';

interface NavEntry {
  to: string;
  labelKey?: string; // i18n key for fixed nav entries
  label?: string; // literal label (tools, from the registry)
  icon: ComponentType<{ width?: number; height?: number; className?: string }>;
  end?: boolean;
}
interface NavSection {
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
    items: [
      { to: '/', labelKey: 'nav.dashboard', icon: IconDashboard, end: true },
      { to: '/conseils', labelKey: 'nav.advice', icon: IconTarget },
      // "What am I aiming at" belongs beside "where do I stand" rather than under
      // wealth: a goal is not something the reader owns, it is what they are putting
      // what they own toward.
      { to: '/objectifs', labelKey: 'nav.goals', icon: IconFlag },
    ],
  },
  // Exactly the things the reader owns, and nothing else: an entry belongs here
  // when it answers "what do I have", and in ANALYSE below when it answers "what
  // is it doing" or "what does it cost me". That rule is why Frais moved down —
  // a fee is not something you own — and it is the question to ask of the next
  // entry somebody adds.
  {
    titleKey: 'nav.section.wealth',
    collapsible: true,
    items: [
      // Two entries and not four: the lines a reader holds are held in accounts and so
      // are the operations that moved through them, and the overview of each of those at
      // once is now an entry of the rail inside /comptes rather than a sibling of it here.
      { to: '/comptes', labelKey: 'nav.accounts', icon: IconLayers },
      { to: '/immobilier', labelKey: 'nav.realEstate', icon: IconHome },
    ],
  },
  // One entry left under this header. The ledger of every operation was the other one,
  // and it is now an entry of the rail inside /comptes: an operation is a movement on an
  // account, so it belongs where the accounts are, exactly as the overview of every held
  // line does. What becomes of a header over a single budget is a question for the maintainer
  // and not for this file.
  {
    titleKey: 'nav.section.daily',
    collapsible: true,
    items: [{ to: '/budget', labelKey: 'nav.budget', icon: IconBudget }],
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
