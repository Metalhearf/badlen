import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { PALETTES, contrast } from '../test/paletteContrast';
import { Chip } from './ui';
import { LanguageSwitch } from '../pages/login/LanguageSwitch';
import i18n from '../i18n';

/**
 * What the chosen chip is allowed to look like, measured rather than asserted in prose.
 *
 * `Chip` is the one drawing behind every view switch in the app, so whatever names the
 * chosen one is spent everywhere at once, and it has two obligations: its label is text, so
 * 4.5:1 against the ground behind it, and it may not rest on hue alone.
 *
 * A fill is the obvious answer and it is the one this measures away. Legibility is not what
 * rules it out -- a fill would be readable -- but a fill has to be seen to say anything, and
 * none of the three grounds shows itself against the card. So the distinction stays on a
 * 1px `--ink` box, which is a shape and not a colour.
 *
 * Two things changed here after the quality review. The class lists are read off a rendered
 * `Chip` rather than out of `ui.tsx` with a regular expression: `toContain('text-ink')`
 * accepts `text-ink-faint`, and the chosen chip was moved to the palest ink of the app with
 * all twelve cases still green. And every figure is held against its floor rather than
 * against the number of the day: darkening an ink from #696c71 to #686b70 improves the
 * contrast and used to redden three files on `expected 5.21 to be 5.14`.
 */

/** WCAG 1.4.3: what a label has to clear against whatever is behind it, at this size. */
const TEXT_MIN = 4.5;
/** WCAG 1.4.11: a part of a control that carries meaning needs this against what it touches. */
const NON_TEXT_MIN = 3;

/** The ground both states are drawn on: the card, which `Card` fills with `--surface`. */
const GROUND = '--surface';

/** The utilities one state of the chip really draws, as the rendered element carries them. */
function chipClasses(active: boolean): string[] {
  render(<Chip active={active}>Mois</Chip>);
  const classes = screen.getByRole('button', { name: 'Mois' }).className.split(/\s+/);
  cleanup();
  return classes;
}

const worst = (pair: (t: Record<string, string>) => number) =>
  PALETTES.map((p) => [p.name, pair(p.tokens)] as const).reduce((low, cur) =>
    cur[1] < low[1] ? cur : low,
  );

/** The lowest of the twenty-four, named so a failure says which appearance broke. */
const floorOf = (pair: (t: Record<string, string>) => number) => {
  const [name, ratio] = worst(pair);
  return { name, ratio };
};

beforeAll(async () => {
  await i18n.changeLanguage('fr');
});

afterEach(cleanup);

describe('the view chip', () => {
  it('names the choice with an --ink box and with no fill', () => {
    const chosen = chipClasses(true);
    const resting = chipClasses(false);
    // Whole utilities, never a prefix: `text-ink-faint` starts with `text-ink`, and that
    // is how the chosen chip once reached the palest ink of the app unnoticed.
    expect(chosen).toContain('text-ink');
    expect(chosen).toContain('shadow-[inset_0_0_0_1px_var(--ink)]');
    expect(resting).toContain('text-ink-soft');
    expect(resting).not.toContain('text-ink');
    // The heart of the measurement: neither state paints its ground, because no ground
    // available stays legible while showing itself.
    for (const state of [chosen, resting])
      expect(state.some((c) => c.startsWith('bg-'))).toBe(false);
  });

  it('holds 4.5:1 on the chosen label, on all twenty-four palettes', () => {
    const { name, ratio } = floorOf((t) => contrast(t['--ink']!, t[GROUND]!));
    expect(ratio, name).toBeGreaterThanOrEqual(TEXT_MIN);
  });

  it('holds 4.5:1 on the resting label, on all twenty-four palettes', () => {
    const { name, ratio } = floorOf((t) => contrast(t['--ink-soft']!, t[GROUND]!));
    expect(ratio, name).toBeGreaterThanOrEqual(TEXT_MIN);
  });

  it('leaves the box itself visible, which is what is left without the colour', () => {
    const { name, ratio } = floorOf((t) => contrast(t['--ink']!, t[GROUND]!));
    expect(ratio, name).toBeGreaterThanOrEqual(NON_TEXT_MIN);
  });

  it('does not refuse the --surface-2 fill on legibility', () => {
    // The old drawing of the Allocation card, and the half of the argument that was lost:
    // this fill fell to 3.94:1 on one appearance. The night of 16 August corrected that
    // ground for every ink of the app, so it now clears the text floor. What rules it out
    // is the assertion below, not this one.
    const { name, ratio } = floorOf((t) => contrast(t['--ink']!, t['--surface-2']!));
    expect(ratio, name).toBeGreaterThanOrEqual(TEXT_MIN);
  });

  it('ruled the two other fills out because they cannot be seen', () => {
    // `--surface` and `--paper` are the only two grounds that keep `--ink` above 4.5.
    // Neither shows itself against the card: a fill nobody can see says nothing, and that
    // is what moved the distinction onto a box.
    expect(worst((t) => contrast(t['--paper']!, t['--surface']!))[1]).toBeLessThan(NON_TEXT_MIN);
    expect(worst((t) => contrast(t['--surface-2']!, t['--surface']!))[1]).toBeLessThan(
      NON_TEXT_MIN,
    );
  });

  it('ruled the filled hover out for the same reason', () => {
    // `hover` moves the ink and never the ground, for the reason above: the only fill a
    // hover could paint is the one that does not show itself. Its legibility holds, and
    // only just, which is the opposite of room for one more wash on top.
    const { name, ratio } = floorOf((t) => contrast(t['--ink-soft']!, t['--surface-2']!));
    expect(ratio, name).toBeGreaterThanOrEqual(TEXT_MIN);
  });
});

/**
 * Everything above is measured against `--surface`, which every other row of chips gets for
 * free by sitting in a `Card`. The sign-in page has no card: its form panel is the page's
 * own `--paper`, and the language pair is the app's only chips drawn on it. So the group
 * carries the ground itself, and the figures above are only true of that pair while it does.
 */
describe('the language pair on the sign-in page', () => {
  const group = () => {
    render(<LanguageSwitch />);
    return screen.getByRole('group');
  };

  it('lays its chips on the ground the twenty-four measurements describe', () => {
    const classes = group().className.split(/\s+/);
    // Whole utilities: `bg-surface-2` is the recessive fill, and it is the one that fails.
    expect(classes).toContain('bg-surface');
    expect(classes).not.toContain('bg-surface-2');
  });

  it('is the same frame as every other chip group', () => {
    const classes = group().className.split(/\s+/);
    for (const utility of ['rounded-[var(--radius-sm)]', 'border', 'border-line', 'p-0.5'])
      expect(classes, utility).toContain(utility);
  });

  it('draws its two languages with Chip, and not with a copy of its classes', () => {
    // A copy does not follow what it copied: the measurements above are of `Chip`, and a
    // pair written out by hand would keep its old drawing while they stayed green. Asked
    // by comparing what the page renders with what the component renders.
    const buttons = [...group().querySelectorAll('button')];
    expect(buttons).toHaveLength(2);
    const chosen = new Set([...chipClasses(true), 'uppercase']);
    const resting = new Set([...chipClasses(false), 'uppercase']);
    for (const button of buttons) {
      const classes = new Set(button.className.split(/\s+/));
      const expected = button.getAttribute('aria-pressed') === 'true' ? chosen : resting;
      expect([...classes].sort(), button.textContent ?? '').toEqual([...expected].sort());
    }
    // And the chosen one stays announced, not only painted.
    expect(buttons.some((b) => b.getAttribute('aria-pressed') === 'true')).toBe(true);
  });
});
