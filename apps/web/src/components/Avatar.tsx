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
import { AVATAR_COLORS, type AvatarColor, type AvatarIcon } from '@badlen/shared';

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

const AVATAR_INK: Partial<Record<AvatarColor, string>> = {
  brand: 'text-brand',
  positive: 'text-positive',
  negative: 'text-negative',
  gold: 'text-gold',
};

/** The share of a chart hue `--ink` still reads on in every palette (avatarTints.test.ts). */
export const AVATAR_TINT_SHARE = 0.15;

/** The ground a chart hue gives the chip, or nothing for an accent, which keeps `--brand-soft`. */
export function avatarGround(color?: string | null): string | undefined {
  return color && AVATAR_COLORS.includes(color as AvatarColor) && !(color in AVATAR_INK)
    ? `color-mix(in srgb, var(--c-${color}) ${AVATAR_TINT_SHARE * 100}%, var(--surface))`
    : undefined;
}

/**
 * The reader's chip: their icon when they picked one, else their initial, in their accent
 * on `--brand-soft`, or in `--ink` on a tint of the chart hue they picked. Decorative, since the name always sits beside it or in its control.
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
  const ground = avatarGround(color);
  return (
    <span
      aria-hidden="true"
      // The ring is the hue at full strength, which the tint cannot be; it carries nothing to read.
      style={
        ground ? { background: ground, boxShadow: `inset 0 0 0 2px var(--c-${color})` } : undefined
      }
      className={clsx(
        'grid shrink-0 place-items-center rounded-full font-semibold',
        ground ? 'text-ink' : ['bg-brand-soft', AVATAR_INK[color as AvatarColor] ?? 'text-brand'],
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
