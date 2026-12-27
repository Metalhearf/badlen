import {
  Baby,
  Bike,
  Cake,
  Camera,
  Car,
  Gift,
  GraduationCap,
  HeartPulse,
  House,
  Laptop,
  Luggage,
  Music,
  PawPrint,
  PiggyBank,
  Plane,
  Sailboat,
  ShoppingCart,
  TreePine,
  Umbrella,
  Wrench,
  type LucideProps,
} from 'lucide-react';

/**
 * The marks a goal can wear, as a 5 by 4 grid.
 *
 * Twenty because that is what a 5 by 4 grid holds, and the order is the grid's reading
 * order rather than an alphabet: the first row is what the examples offer, so a reader
 * starting from one of them finds their mark already lit in the top left.
 *
 * The names are lucide's own and they are what the column stores, so a mark survives a
 * backup and a restore as a word rather than as a position in this array. `iconFor`
 * answers null for a name this build no longer offers, which is what keeps an older
 * file from putting an empty bubble on screen.
 */
export const GOAL_ICONS = [
  'House',
  'Car',
  'Umbrella',
  'Plane',
  'Luggage',
  'Cake',
  'Gift',
  'ShoppingCart',
  'HeartPulse',
  'GraduationCap',
  'Baby',
  'PawPrint',
  'Wrench',
  'Laptop',
  'Bike',
  'Music',
  'Camera',
  'Sailboat',
  'TreePine',
  'PiggyBank',
] as const;

export type GoalIcon = (typeof GOAL_ICONS)[number];

const GLYPHS: Record<GoalIcon, React.ComponentType<LucideProps>> = {
  House,
  Car,
  Umbrella,
  Plane,
  Luggage,
  Cake,
  Gift,
  ShoppingCart,
  HeartPulse,
  GraduationCap,
  Baby,
  PawPrint,
  Wrench,
  Laptop,
  Bike,
  Music,
  Camera,
  Sailboat,
  TreePine,
  PiggyBank,
};

function isGoalIcon(name: string): name is GoalIcon {
  return Object.hasOwn(GLYPHS, name);
}

/**
 * A goal's mark, in the bubble it always wears, or the fallback bubble when the goal
 * carries no mark or one this build does not know.
 */
export function GoalBubble({
  icon,
  className,
  size = 20,
  tone,
}: {
  icon: string | null;
  className?: string;
  size?: number;
  /** The colour the mark is drawn in, when its caller has a standing to say. */
  tone?: string;
}) {
  const Glyph = icon && isGoalIcon(icon) ? GLYPHS[icon] : PiggyBank;
  return (
    <span
      aria-hidden="true"
      className={
        className ??
        'inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-brand-soft text-brand'
      }
    >
      <Glyph
        size={size}
        strokeWidth={1.6}
        absoluteStrokeWidth
        style={tone ? { color: tone } : undefined}
      />
    </span>
  );
}

/**
 * The glyph alone, for the callers that draw their own frame: the picker's cells and
 * its trigger, and the starter examples, which wear it beside their name.
 *
 * Always `aria-hidden`, because a mark says nothing on its own: every call site already
 * carries the name, as the label of a radio, as the trigger's `aria-label`, or as the
 * text of the button it sits in. A second announcement would only repeat it as "image".
 */
export function GoalGlyph({ icon, size = 20 }: { icon: GoalIcon; size?: number }) {
  const Glyph = GLYPHS[icon];
  return <Glyph aria-hidden="true" size={size} strokeWidth={1.6} absoluteStrokeWidth />;
}
