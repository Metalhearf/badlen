// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { AVATAR_COLORS } from '@badlen/shared';
import { AVATAR_TINT_SHARE, avatarGround } from '../components/Avatar';
import { contrast, PALETTES, tintOver } from './paletteContrast';

// A chart hue misses 3:1 as ink on some palette whatever the ground, so the three the avatar
// offers tint the chip instead, and the glyph or initial on it is `--ink`, held as text.
describe('the avatar colours taken from the charts', () => {
  const tinted = AVATAR_COLORS.filter((color) => avatarGround(color));

  it('are the three hues the accents do not already cover', () => {
    expect(tinted).toEqual(['crypto', 'real-estate', 'collectible']);
  });

  it('give a colour no longer offered no ground, so the chip falls back to the main one', () => {
    expect(avatarGround('livret')).toBeUndefined();
  });

  it('hold 4.5:1 for --ink on their tint, on all twenty-four palettes', () => {
    for (const palette of PALETTES) {
      for (const color of tinted) {
        const hue = palette.tokens[`--c-${color}`];
        expect(hue, `${palette.name} --c-${color}`).toMatch(/^#[0-9a-f]{6}$/i);
        const ground = tintOver(hue!, AVATAR_TINT_SHARE, palette.tokens['--surface']!);
        expect(
          Number(contrast(palette.tokens['--ink']!, ground).toFixed(2)),
          `${palette.name}: --ink sur ${color}`,
        ).toBeGreaterThanOrEqual(4.5);
      }
    }
  });
});
