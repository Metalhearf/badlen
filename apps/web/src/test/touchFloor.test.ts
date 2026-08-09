// @vitest-environment node
// Nothing here renders; this reads the sources off disk.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * The 44px touch floor, and the one question it is allowed to ask.
 *
 * The floor exists so a finger can hit a control. A finger is a pointing device, so
 * the query is `pointer: coarse` and never a width. Written as a width it was wrong
 * in both directions at once: a 900px window on a laptop, driven by a mouse, got the
 * thumb sizes (the time-window selector went 24px to 44px the moment the window
 * crossed 1024, which is what a reader reported as the control suddenly thickening),
 * and a tablet in landscape is 1366px wide, so it sat on the desktop side of the same
 * line and got the pointer sizes under a thumb.
 *
 * Both readings are invisible in a unit test: jsdom resolves no media query, so every
 * one of these classes renders the same whatever its variant says. The only thing that
 * catches a floor going back onto a breakpoint is the source, which is what this reads.
 *
 * `any-pointer: coarse` is refused for the same reason the width was: it is true of
 * every touch-screen laptop, so it hands the floor back to the mouse that started this.
 */
describe('the 44px touch floor', () => {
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

  /**
   * A Tailwind class whose utility is one of the four spellings of 44px, carrying at
   * least one variant. `11` is `2.75rem`, and these are the only utilities that reach
   * it: a floor (`min-h`/`min-w`) or a drawn square (`h`/`w`).
   */
  const FLOOR = /(?<![\w:-])((?:[\w[\]().%,/-]+:)+)(min-h-11|min-w-11|h-11|w-11)(?![\w-])/g;

  it('is asked for by the pointer, never by a breakpoint', () => {
    const offenders: string[] = [];
    for (const { file, text } of sources) {
      for (const match of text.matchAll(FLOOR)) {
        // The variant run is what the pattern matched on, so it is there; the `??` is for
        // the type, which cannot know that a group outside every alternation always is.
        const variants = match[1] ?? '';
        if (!variants.includes('pointer-coarse:')) offenders.push(`${file}: ${match[0]}`);
      }
    }
    expect(offenders).toEqual([]);
  });

  it('reads the primary pointer, not any pointer the device happens to own', () => {
    const offenders = sources
      .filter(({ text }) => text.includes('any-pointer-coarse:'))
      .map(({ file }) => file);
    expect(offenders).toEqual([]);
  });

  /**
   * The floor is real, not just correctly spelled: the app's own button, chip, field
   * and rail entry are the four shapes everything else is built from.
   */
  it('is still on the four controls the rest of the app is made of', () => {
    const ui = sources.find(({ file }) => file.endsWith('components/ui.tsx'));
    expect(ui).toBeDefined();
    expect(ui!.text.match(/pointer-coarse:min-h-11/g)?.length).toBeGreaterThanOrEqual(4);
  });
});
