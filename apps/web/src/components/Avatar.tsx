import { clsx } from 'clsx';
import {
  Anchor,
  Bird,
  Cat,
  Cloud,
  Coffee,
  Compass,
  Dog,
  Fish,
  Flame,
  Flower2,
  Gem,
  Leaf,
  Moon,
  Mountain,
  Music,
  Rabbit,
  Rocket,
  Snowflake,
  Sprout,
  Squirrel,
  Star,
  Sun,
  Turtle,
  Zap,
  type LucideProps,
} from 'lucide-react';
import type { AvatarColor, AvatarIcon } from '@badlen/shared';

export const AVATAR_GLYPHS: Record<AvatarIcon, React.ComponentType<LucideProps>> = {
  Cat,
  Dog,
  Bird,
  Fish,
  Rabbit,
  Turtle,
  Squirrel,
  Leaf,
  Flower2,
  Sprout,
  Mountain,
  Sun,
  Moon,
  Star,
  Cloud,
  Snowflake,
  Flame,
  Zap,
  Rocket,
  Anchor,
  Compass,
  Coffee,
  Music,
  Gem,
};

const AVATAR_INK: Record<AvatarColor, string> = {
  brand: 'text-brand',
  positive: 'text-positive',
  negative: 'text-negative',
  gold: 'text-gold',
};

/**
 * The reader's chip: their icon when they picked one, else their initial, in their accent
 * on `--brand-soft`. Decorative, since the name always sits beside it or in its control.
 */
export function Avatar({
  name,
  icon,
  color,
  className = 'h-7 w-7 text-xs',
}: {
  name: string;
  icon?: string | null;
  color?: string | null;
  className?: string;
}) {
  // A name this build no longer offers falls back to the initial rather than to nothing.
  const Glyph = icon ? AVATAR_GLYPHS[icon as AvatarIcon] : undefined;
  return (
    <span
      aria-hidden="true"
      className={clsx(
        'grid shrink-0 place-items-center rounded-full bg-brand-soft font-semibold',
        AVATAR_INK[color as AvatarColor] ?? 'text-brand',
        className,
      )}
    >
      {Glyph ? (
        <Glyph className="h-[60%] w-[60%]" strokeWidth={2} />
      ) : (
        (name || '?').charAt(0).toUpperCase()
      )}
    </span>
  );
}
