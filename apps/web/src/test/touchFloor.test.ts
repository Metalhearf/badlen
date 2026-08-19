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

  /**
   * The shapes that were measured under the floor and corrected, each one held by name.
   *
   * A spelling rule cannot say whether a target is 44px: only a browser can, and that is
   * `tools/touch.mjs`, which measures the rendered hit area of every target of every page
   * on a coarse pointer. What this adds is the one thing the sweep cannot do — fail in
   * `pnpm test` when a floor is deleted from a control that had to be given one, rather
   * than the next full sweep finding it again months later.
   *
   * The row action is the loudest of them: the operations table drew its own icon button
   * beside `RowIconButton`, which has carried the floor all along, and the copy did not.
   * Six hundred targets of 32 square on one page came from that single divergence.
   */
  it.each([
    ['components/rowActions.tsx', 'the row action every list is supposed to use'],
    ['components/accounts/OperationsOverview.tsx', "the operations table's own copy of it"],
    ['pages/settings/CategoriesTab.tsx', 'the rename, add and delete of a category'],
    ['pages/settings/SecurityTab.tsx', 'revoking a session'],
    ['components/accounts/AssetsTable.tsx', 'the sortable column headers'],
    ['components/progress/OnboardingCard.tsx', 'the steps of the first-run card'],
    ['components/tools/BudgetSankey.tsx', 'the budget rows and their delete'],
    ['pages/Performance.tsx', 'the two named lines of a year, on the phone'],
    ['components/goals/AccountPicker.tsx', 'the account rows a goal is built from'],
    ['components/goals/IconPicker.tsx', "the square that opens a goal's icons"],
    ['components/accounts/AddLotDialog.tsx', 'the way to a first line, from the order form'],
    ['components/accounts/LineRepairDialog.tsx', 'closing the repair of a held line'],
    ['components/accounts/LinePanel.tsx', 'closing the panel of a held line'],
  ])('is on %s (%s)', (file) => {
    const source = sources.find((s) => s.file.endsWith(file));
    expect(source).toBeDefined();
    expect(source!.text).toMatch(/pointer-coarse:min-[hw]-11/);
  });

  /**
   * Every slider, because a slider has no size of its own worth the name.
   *
   * `input[type="range"]` renders 16px tall in this engine, thumb included, and no
   * padding or line-height changes that: the four in this app all measured 308 by 16
   * under a finger. The floor grows the box and leaves the track and the thumb exactly
   * where they were, so this is the whole correction and it is the same one everywhere,
   * which is why it is asked of every file rather than of a list of names.
   */
  it('is on every range slider in the app', () => {
    const offenders = sources
      .map(({ file, text }) => ({
        file,
        sliders: (text.match(/type="range"/g) ?? []).length,
        floors: (text.match(/pointer-coarse:min-h-11/g) ?? []).length,
      }))
      .filter(({ sliders, floors }) => sliders > 0 && floors < sliders)
      .map(({ file }) => file);
    expect(offenders).toEqual([]);
  });

  /**
   * The entry of a list, which is a target no page-at-rest sweep can see.
   *
   * A `Select` entry is 32px on its own padding, and a list that is not open draws
   * nothing at all: this was found by the overlay run of `tools/touch.mjs`, the one
   * that presses the controls of a page instead of reading it, and it is the same
   * entry in all twenty-six lists of the app.
   */
  it('is on the entries of the house dropdown', () => {
    const ui = sources.find(({ file }) => file.endsWith('components/ui.tsx'));
    expect(ui).toBeDefined();
    const entry = ui!.text.slice(ui!.text.indexOf('role="option"'));
    // As far as the end of that one element, comments included: the floor belongs to the
    // entry itself and not to the list around it.
    expect(entry.slice(0, entry.indexOf('</button>'))).toContain('pointer-coarse:min-h-11');
  });

  /**
   * The trend of a line, which is a drawing and not a control.
   *
   * `tools/touch.mjs` reported ten targets of 96 x 28 on `/positions` for four iterations
   * running, and they are the sparklines: recharts makes every chart a
   * `<svg role="application" tabindex="0">`, so a sweep sees a focusable thing under the
   * floor. Growing it grows every row, which is a product decision, so what a tap on it
   * does was measured instead: nothing opens, nothing navigates, no text changes, and the
   * only effect is a `recharts-active-dot` of 4px, which says nothing here because this
   * chart has no `Tooltip`. A region that accepts no pointer action is not a target, so
   * the fix is to stop accepting one, and the press then falls through to the record card,
   * which is what the finger was aiming at.
   *
   * Two things hold this together and both are read here: the `pointer-events-none`, and
   * the absence of a `Tooltip` in the sparkline, since a tooltip would make the pointer
   * carry information and the whole argument with it.
   *
   * The trend outlived the page it was measured on: /positions is gone and the column is
   * drawn by `AssetsTable`, wherever it lists held lines.
   */
  it('leaves the trend of a line to the record it is drawn in', () => {
    const chart = sources.find((s) => s.file.endsWith('components/accounts/Sparkline.tsx'));
    expect(chart).toBeDefined();
    expect(chart!.text).toContain('className="pointer-events-none"');
    expect(chart!.text).not.toContain('<Tooltip');
  });

  /**
   * The one way out, and what it costs to take it.
   *
   * WCAG 2.5.5 exempts a control whose function another control on the same page offers
   * at full size, which is what a stepper beside a number field is. That is a fact about
   * a pair of controls and no sweep can read it off one of them, so it is claimed in the
   * markup: `data-touch-exempt` carrying the reason. The reason is the whole point — an
   * exemption with no argument in it is a way of going quiet — so it is required here to
   * be a sentence rather than a flag, and `tools/touch.mjs` prints every claim it finds.
   */
  it('lets the markup claim an exemption only with a reason written out', () => {
    const claims = sources.flatMap(({ file, text }) =>
      [...text.matchAll(/data-touch-exempt="([^"]*)"/g)].map((m) => ({ file, why: m[1] ?? '' })),
    );
    const thin = claims.filter(({ why }) => why.trim().split(/\s+/).length < 5);
    expect(thin).toEqual([]);
  });

  /**
   * Room for a tap square that is drawn nowhere, which no floor utility can ask for.
   *
   * `InfoDot` gets its 44px from an empty `::after` stretched past its edges, so its
   * target lives outside its box and two things can eat it: another mark's square laid
   * over the same pixels, and a scroller clipping it. Both were on `/performance`, the
   * densest page of the app: the annual record put two marks 22px apart on the phone, and
   * `overflow-x-auto` cut the head's two marks to 43px tall because a scroller clips on
   * both axes. The first is fixed by the floor on the line above; the second by four
   * pixels of padding inside the scroller, which is where the clip is, and that is not a
   * floor utility, so nothing else here would notice it going away.
   */
  it('leaves the information marks of /performance their square inside the scroller', () => {
    const page = sources.find((s) => s.file.endsWith('pages/Performance.tsx'));
    expect(page).toBeDefined();
    expect(page!.text).toContain('overflow-x-auto pointer-coarse:pt-1');
  });
});
