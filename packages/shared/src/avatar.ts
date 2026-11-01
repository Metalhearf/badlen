/**
 * What a reader's avatar may be: a lucide icon name and an accent token, both closed lists
 * the API refuses anything outside of. Neither set means the initial, as before.
 */
export const AVATAR_ICONS = [
  'Cat',
  'Dog',
  'Bird',
  'Fish',
  'Rabbit',
  'Turtle',
  'Squirrel',
  'Leaf',
  'Flower2',
  'Sprout',
  'Mountain',
  'Sun',
  'Moon',
  'Star',
  'Cloud',
  'Snowflake',
  'Flame',
  'Zap',
  'Rocket',
  'Anchor',
  'Compass',
  'Coffee',
  'Music',
  'Gem',
] as const;
export type AvatarIcon = (typeof AVATAR_ICONS)[number];

// The four accents, which every palette holds at 4.5:1 on `--brand-soft` (accentsAsInk.test.ts).
export const AVATAR_COLORS = ['brand', 'positive', 'negative', 'gold'] as const;
export type AvatarColor = (typeof AVATAR_COLORS)[number];
