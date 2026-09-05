// @vitest-environment node
// Nothing here renders; this reads the sources off disk.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Every chart box owns a height, and a floor is not one.
 *
 * `ChartFrame` puts a `<ResponsiveContainer height="100%">` inside the box its caller
 * classes, so the box has to give that percentage something to resolve against. A
 * `height` does. A `min-height` does not, and it is worse than not doing it: the box is
 * drawn at the floor, so the card is exactly as tall as it would be with a chart in it,
 * and the chart inside is 0 px. The reader gets a titled card, its period chips, its
 * amount, and 224 px of blank paper where the curve is.
 *
 * The pair that produces it is `min-h-*` together with `flex-1`. `flex-1` is
 * `flex-basis: 0`, and a flex item whose basis is zero has no definite main size unless
 * its own flex container has one; the box then resolves `100%` against nothing. Where the
 * card is stretched by a row it sits in -- the Performance curve beside a distribution
 * ring, the fee scanner in its row of three -- the container does have a height and the
 * chart appears, which is exactly what let this survive: it worked on every screen but
 * the ones where the card stands alone. On the demonstration account those are the
 * passbooks, whose Performance card is the only drawing on their screen; measured in
 * Chromium at 1280, 768, 390 and 1600, the box 700 x 224 and the container inside it
 * 700 x 0, with no `<svg>` at all.
 *
 * `h-* grow` is the fix and keeps every measurement the floor was chosen for: the box is
 * the height where nothing stretches it (224 px on a passbook) and grows past it where
 * something does (244 px on the securities category at 1280, the same figure `flex-1`
 * gave). So this refuses the pair rather than the floor: a `min-h` on a box that does not
 * flex is a different thing and answers for itself.
 */
describe('the box a chart is drawn in', () => {
  const root = join(__dirname, '..');
  const sources: { file: string; text: string }[] = [];
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir)) {
      const path = join(dir, entry);
      if (statSync(path).isDirectory()) walk(path);
      else if (entry.endsWith('.tsx') && !entry.includes('.test.'))
        sources.push({ file: path.slice(root.length + 1), text: readFileSync(path, 'utf8') });
    }
  };
  walk(root);

  /** Every `<ChartFrame ...>` opening tag, up to the `>` that closes it. */
  const FRAMES = /<ChartFrame\b[^>]*>/g;

  it('is read by more than a handful of charts, or this walk proves nothing', () => {
    const found = sources.flatMap(({ text }) => [...text.matchAll(FRAMES)]);
    expect(found.length).toBeGreaterThan(10);
  });

  it('never asks a percentage to resolve against a floor', () => {
    const offenders: string[] = [];
    for (const { file, text } of sources) {
      for (const match of text.matchAll(FRAMES)) {
        const tag = match[0];
        const grows = /\bflex-1\b/.test(tag);
        const floors = /\bmin-h-[\w[\].%/-]+/.test(tag);
        if (grows && floors) offenders.push(`${file}: ${tag.replace(/\s+/g, ' ')}`);
      }
    }
    expect(offenders).toEqual([]);
  });

  /**
   * And the two charts that grow do carry a height, which is the other half: dropping
   * `flex-1` for `grow` is only a fix if the height it falls back on is there.
   */
  it('gives a growing chart a height to grow from', () => {
    const offenders: string[] = [];
    for (const { file, text } of sources) {
      for (const match of text.matchAll(FRAMES)) {
        const tag = match[0];
        if (!/\b(grow|flex-1)\b/.test(tag)) continue;
        // `(?<![\w-])` and not `\b`: a word boundary sits between the dash and the `h`
        // of `min-h-48`, so a bare `\bh-` would read a floor as a height and pass.
        if (!/(?<![\w-])h-[\w[\].%/-]+/.test(tag))
          offenders.push(`${file}: ${tag.replace(/\s+/g, ' ')}`);
      }
    }
    expect(offenders).toEqual([]);
  });
});
