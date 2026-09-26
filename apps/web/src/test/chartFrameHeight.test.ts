// @vitest-environment node
// Nothing here renders; this reads the sources off disk.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Every chart box owns a height, and a floor is not one.
 *
 * `ChartFrame` puts a `<ResponsiveContainer height="100%">` inside the box its caller
 * classes, so the box has to give that percentage something to resolve against. A `height`
 * does; a `min-height` does not, and is worse than nothing: the card is exactly as tall as
 * it would be with a chart in it, and the chart inside is 0px.
 *
 * The pair that produces it is `min-h-*` together with `flex-1`, whose basis of zero
 * leaves the box no definite main size unless its own container has one. Where a row
 * stretches the card the container does have a height and the chart appears, which is why
 * it survives on every screen but the ones where the card stands alone.
 *
 * `h-* grow` is the fix and keeps every measurement the floor was chosen for. So this
 * refuses the pair rather than the floor: a `min-h` on a box that does not flex is a
 * different thing and answers for itself.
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
