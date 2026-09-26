// @vitest-environment node
// Nothing here renders: it reads the component and the stylesheet, and does arithmetic.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { PALETTES, contrast } from '../test/paletteContrast';

/**
 * What the chosen chip is allowed to look like, measured rather than asserted in prose.
 *
 * `Chip` is the one drawing behind every view switch in the app, so whatever names the
 * chosen one is spent everywhere at once, and it has two obligations: its label is text,
 * so 4.5:1 against the ground behind it, and it may not rest on hue alone.
 *
 * A fill is the obvious answer and it is the one this measures away. Legibility is not
 * what rules it out -- a fill would be readable -- but a fill has to be seen to say
 * anything, and none of the three grounds shows itself against the card. So the
 * distinction stays on a 1px `--ink` box, which is a shape and not a colour.
 *
 * The classes are read out of `ui.tsx` rather than listed here: a contrast test measuring
 * a treatment the component stopped drawing passes while the screen regresses.
 */

/** WCAG 1.4.3: what a label has to clear against whatever is behind it, at this size. */
const TEXT_MIN = 4.5;
/** WCAG 1.4.11: a part of a control that carries meaning needs this against what it touches. */
const NON_TEXT_MIN = 3;

const UI = readFileSync(fileURLToPath(new URL('./ui.tsx', import.meta.url)), 'utf8');

/** The two arms of `Chip`'s ternary, as the component spells them. */
const [CHOSEN, RESTING] = (() => {
  // Up to whatever `ui.tsx` exports next: the parameter list closes on a `}` in the
  // first column of its own, so that brace cannot be the end of the function.
  const body = /export function Chip\(([\s\S]*?)(?:\n\/\*\*|\nexport |$)/.exec(UI);
  if (!body) throw new Error('Chip is no longer a function declared in ui.tsx');
  const arm = /active[\s\n]*\?[\s\n]*'([^']*)'[\s\n]*:[\s\n]*'([^']*)'/.exec(body[1]!);
  if (!arm) throw new Error('Chip no longer names its two states in one ternary');
  return [arm[1]!, arm[2]!];
})();

/** The ground both states are drawn on: the card, which `Card` fills with `--surface`. */
const GROUND = '--surface';

/**
 * The one screen that carries chips outside a card: the sign-in page, whose language
 * pair is a `Chip` group like the rest but sits on `--paper` rather than in a card.
 * Every figure below is `--ink` and `--ink-soft` against `--surface`, so they only
 * describe that pair while its own frame keeps painting that ground. Read off the page
 * instead of trusted: the ground is a class on a div, one edit away from being dropped.
 */
const LOGIN_GROUP = (() => {
  const login = readFileSync(
    fileURLToPath(new URL('../pages/login/LanguageSwitch.tsx', import.meta.url)),
    'utf8',
  );
  // The opening tag of the element that names itself the language group: from its `<`
  // to the `>` that closes the tag, which no attribute of it contains.
  const group = /<(\w+)([^>]*aria-label=\{t\('common:language\.label'\)\}[^>]*)>/.exec(login);
  if (!group) throw new Error('the sign-in language switch no longer names itself a group');
  const className = /className="([^"]*)"/.exec(group[2]!);
  if (!className) throw new Error('the sign-in language group no longer carries a class list');
  const body = login.slice(group.index + group[0].length).split(`</${group[1]!}>`)[0]!;
  return { tag: group[1]!, attrs: group[2]!, className: className[1]!, body };
})();

const worst = (pair: (t: Record<string, string>) => number) =>
  PALETTES.map((p) => [p.name, pair(p.tokens)] as const).reduce((low, cur) =>
    cur[1] < low[1] ? cur : low,
  );

describe('the view chip', () => {
  it('names the choice with an --ink box and with no fill', () => {
    expect(CHOSEN).toContain('text-ink');
    expect(CHOSEN).toContain('shadow-[inset_0_0_0_1px_var(--ink)]');
    expect(RESTING).toContain('text-ink-soft');
    // Le cœur de la mesure : ni l'un ni l'autre etat ne peint son fond, parce
    // qu'aucun fond disponible ne reste lisible tout en se voyant.
    expect(CHOSEN).not.toMatch(/\bbg-/);
    expect(RESTING).not.toMatch(/\bbg-/);
  });

  it('holds 4.5:1 on the chosen label, on all twenty-four palettes', () => {
    for (const p of PALETTES) {
      expect(contrast(p.tokens['--ink']!, p.tokens[GROUND]!), p.name).toBeGreaterThanOrEqual(
        TEXT_MIN,
      );
    }
  });

  it('holds 4.5:1 on the resting label, on all twenty-four palettes', () => {
    for (const p of PALETTES) {
      expect(contrast(p.tokens['--ink-soft']!, p.tokens[GROUND]!), p.name).toBeGreaterThanOrEqual(
        TEXT_MIN,
      );
    }
  });

  it('leaves the box itself visible, which is what is left without the colour', () => {
    for (const p of PALETTES) {
      expect(contrast(p.tokens['--ink']!, p.tokens[GROUND]!), p.name).toBeGreaterThanOrEqual(
        NON_TEXT_MIN,
      );
    }
  });

  it('has 5.61 on the chosen one and 5.14 at rest for its worst cases', () => {
    // Les deux chiffres que le composant cite. Sans cette assertion, seul le plancher de
    // 4.5 est tenu et la prose vieillirait en silence. Elle a d'ailleurs vieilli une fois :
    // 4.86 en solarized sombre et 4.60 sur le repos etaient les valeurs d'avant que la
    // nuit du 16 aout ne remonte les jetons d'encre, et c'est cette assertion qui l'a dit.
    const choisi = worst((t) => contrast(t['--ink']!, t[GROUND]!));
    expect(choisi[0]).toBe('solarized dark');
    expect(Number(choisi[1].toFixed(2))).toBe(5.61);

    const repos = worst((t) => contrast(t['--ink-soft']!, t[GROUND]!));
    expect(repos[0]).toBe('ayu light');
    expect(Number(repos[1].toFixed(2))).toBe(5.14);
  });

  it('does not refuse the --surface-2 fill on legibility, and says by how much it passes', () => {
    // L'ancien dessin de la carte Allocation, et la moitie perdue de l'argument : cet
    // aplat tombait a 3.94:1 en solarized sombre. La nuit du 16 aout a corrige ce fond
    // pour toutes les encres de l'application, donc il tient desormais le plancher du
    // texte. Ce qui l'ecarte est l'assertion suivante, pas celle-ci.
    const ancien = worst((t) => contrast(t['--ink']!, t['--surface-2']!));
    expect(ancien[0]).toBe('solarized light');
    expect(Number(ancien[1].toFixed(2))).toBe(4.53);
    expect(ancien[1]).toBeGreaterThanOrEqual(TEXT_MIN);
  });

  it('ruled the two other fills out because they cannot be seen', () => {
    // --surface et --paper sont les deux seuls fonds qui gardent --ink au-dessus de 4.5.
    // Aucun des deux ne se distingue de la carte : un aplat qui ne se voit pas ne dit
    // rien, et c'est ce qui a fait passer la distinction sur une boite.
    expect(worst((t) => contrast(t['--paper']!, t['--surface']!))[1]).toBeLessThan(NON_TEXT_MIN);
    expect(worst((t) => contrast(t['--surface-2']!, t['--surface']!))[1]).toBeLessThan(
      NON_TEXT_MIN,
    );
  });

  it('ruled the filled hover out for the same reason', () => {
    // `hover` deplace l'encre et jamais le fond, et pour la raison ci-dessus : le seul
    // aplat qu'un survol pourrait peindre ne se voit pas contre la carte. Sa lisibilite,
    // elle, tient tout juste depuis la nuit du 16 aout, a trois millemes du plancher en
    // tokyo-night clair, ce qui est le contraire d'une marge ou poser une teinte de plus.
    const survol = worst((t) => contrast(t['--ink-soft']!, t['--surface-2']!));
    expect(survol[0]).toBe('tokyo-night light');
    expect(Number(survol[1].toFixed(2))).toBe(4.5);
    expect(survol[1]).toBeGreaterThanOrEqual(TEXT_MIN);
  });
});

/**
 * Everything above is measured against `--surface`, which every other row of chips gets
 * for free by sitting in a `Card`. The sign-in page has no card: its form panel is the
 * page's own `--paper`, and the language pair is the app's only chips drawn on it. So
 * the group carries the ground itself, and the figures above are only true of that pair
 * while it does. This is the whole reason the sign-in switch is checked here at all.
 */
describe('the language pair on the sign-in page', () => {
  it('lays its chips on the ground the twenty-four measurements describe', () => {
    expect(LOGIN_GROUP.className).toContain('bg-surface');
    // `bg-surface-2` contient `bg-surface` : la mesure ci-dessus vaut pour le premier
    // et pour lui seul, et l'aplat recessif est justement celui qui echoue a 3.94.
    expect(LOGIN_GROUP.className).not.toMatch(/\bbg-surface-2\b/);
  });

  it('is the same frame as every other chip group', () => {
    for (const utility of ['rounded-[var(--radius-sm)]', 'border', 'border-line', 'p-0.5']) {
      expect(LOGIN_GROUP.className.split(/\s+/), utility).toContain(utility);
    }
  });

  it('stays a named group, and not two buttons side by side', () => {
    expect(LOGIN_GROUP.tag).toBe('div');
    expect(LOGIN_GROUP.attrs).toContain('role="group"');
  });

  it('draws its two languages with Chip, and not with a copy of its classes', () => {
    // Une copie ne suit pas ce qu'elle a copie : les mesures ci-dessus lisent `ui.tsx`,
    // et une paire recopiee garderait son ancien dessin en les laissant vertes. Un seul
    // `<Chip` parce que les deux langues sont un `map` sur `['fr', 'en']`.
    expect(LOGIN_GROUP.body.match(/<Chip\b/g)).toHaveLength(1);
    expect(LOGIN_GROUP.body).toMatch(/\['fr', 'en'\][\s\S]*\.map\(/);
    expect(LOGIN_GROUP.body).not.toMatch(/<button\b/);
    // L'etat choisi reste annonce, et pas seulement peint.
    expect(LOGIN_GROUP.body).toContain('aria-pressed=');
  });
});
