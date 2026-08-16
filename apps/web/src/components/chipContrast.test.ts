// @vitest-environment node
// Nothing here renders: it reads the component and the stylesheet, and does arithmetic.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { PALETTES, contrast } from '../test/paletteContrast';

/**
 * What the chosen chip is allowed to look like, measured rather than asserted in prose.
 *
 * `Chip` is the one drawing behind every view switch in the app: the seven windows over
 * the wealth curve, the two readings of that curve, the two readings of the allocation
 * ring beside it, net against invested on Performance, the three appearances in
 * Preferences. So whatever names the chosen one is spent everywhere at once, and it has
 * two obligations. Its label is text, so 4.5:1 against the ground behind it. And it may
 * not rest on hue alone, because a reader who cannot separate two colours still has to
 * see which period the curve is drawn over.
 *
 * A fill is the obvious answer and it is the one this measures away. It used to be
 * measured away on legibility: `--surface-2` is the app's own recessed grey and the
 * drawing the allocation card used to carry, and `--ink` on it read 3.94:1 in solarized
 * dark, under the floor in the palette the owner reads in. That half of the argument is
 * gone, and it was the accessibility night of 16 August that took it: it lifted every
 * ink onto `--surface-2` to the 4.5 floor, so the worst of that pair is now 4.53:1
 * (solarized light) and a fill would be readable.
 *
 * The other half stands untouched, and it is the one that decides. A fill has to be seen
 * to say anything, and none of the three grounds shows itself against the card: 1.06:1
 * for `--surface-2` on `--surface` at its widest, 1.00:1 for `--paper`, against the 3:1
 * a meaningful part of a control owes. So there is still no fill that both stays legible
 * and shows itself, and the distinction stays on a 1px `--ink` box, which is 5.61:1 at
 * its floor and is a shape, not a colour.
 *
 * The classes are read out of `ui.tsx` rather than listed here. A copy has no way to
 * stay in step with what it copied, and a contrast test measuring a treatment the
 * component stopped drawing passes while the screen regresses.
 *
 * Contrast is a ratio of relative luminances and nothing else, so every figure below is
 * already the greyscale answer: it does not move when the hue is taken away.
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
  const login = readFileSync(fileURLToPath(new URL('../pages/Login.tsx', import.meta.url)), 'utf8');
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

describe('la puce de vue', () => {
  it('nomme le choix par une boite --ink et par aucun aplat', () => {
    expect(CHOSEN).toContain('text-ink');
    expect(CHOSEN).toContain('shadow-[inset_0_0_0_1px_var(--ink)]');
    expect(RESTING).toContain('text-ink-soft');
    // Le cœur de la mesure : ni l'un ni l'autre etat ne peint son fond, parce
    // qu'aucun fond disponible ne reste lisible tout en se voyant.
    expect(CHOSEN).not.toMatch(/\bbg-/);
    expect(RESTING).not.toMatch(/\bbg-/);
  });

  it('tient 4.5:1 sur le libelle choisi, dans les vingt-quatre palettes', () => {
    for (const p of PALETTES) {
      expect(contrast(p.tokens['--ink']!, p.tokens[GROUND]!), p.name).toBeGreaterThanOrEqual(
        TEXT_MIN,
      );
    }
  });

  it('tient 4.5:1 sur le libelle au repos, dans les vingt-quatre palettes', () => {
    for (const p of PALETTES) {
      expect(contrast(p.tokens['--ink-soft']!, p.tokens[GROUND]!), p.name).toBeGreaterThanOrEqual(
        TEXT_MIN,
      );
    }
  });

  it('laisse voir la boite elle-meme, qui est ce qui reste sans la couleur', () => {
    for (const p of PALETTES) {
      expect(contrast(p.tokens['--ink']!, p.tokens[GROUND]!), p.name).toBeGreaterThanOrEqual(
        NON_TEXT_MIN,
      );
    }
  });

  it('a pour pires cas 5.61 sur le choisi et 5.14 sur le repos', () => {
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

  it("ne refuse plus l'aplat --surface-2 sur la lisibilite, et dit de combien il passe", () => {
    // L'ancien dessin de la carte Allocation, et la moitie perdue de l'argument : cet
    // aplat tombait a 3.94:1 en solarized sombre. La nuit du 16 aout a corrige ce fond
    // pour toutes les encres de l'application, donc il tient desormais le plancher du
    // texte. Ce qui l'ecarte est l'assertion suivante, pas celle-ci.
    const ancien = worst((t) => contrast(t['--ink']!, t['--surface-2']!));
    expect(ancien[0]).toBe('solarized light');
    expect(Number(ancien[1].toFixed(2))).toBe(4.53);
    expect(ancien[1]).toBeGreaterThanOrEqual(TEXT_MIN);
  });

  it('a ecarte les deux autres aplats parce qu ils ne se voient pas', () => {
    // --surface et --paper sont les deux seuls fonds qui gardent --ink au-dessus de 4.5.
    // Aucun des deux ne se distingue de la carte : un aplat qui ne se voit pas ne dit
    // rien, et c'est ce qui a fait passer la distinction sur une boite.
    expect(worst((t) => contrast(t['--paper']!, t['--surface']!))[1]).toBeLessThan(NON_TEXT_MIN);
    expect(worst((t) => contrast(t['--surface-2']!, t['--surface']!))[1]).toBeLessThan(
      NON_TEXT_MIN,
    );
  });

  it('a ecarte le survol en aplat pour la meme raison', () => {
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
describe('la paire de langues de la page de connexion', () => {
  it('pose ses puces sur le fond que les vingt-quatre mesures decrivent', () => {
    expect(LOGIN_GROUP.className).toContain('bg-surface');
    // `bg-surface-2` contient `bg-surface` : la mesure ci-dessus vaut pour le premier
    // et pour lui seul, et l'aplat recessif est justement celui qui echoue a 3.94.
    expect(LOGIN_GROUP.className).not.toMatch(/\bbg-surface-2\b/);
  });

  it('est le meme cadre que les autres groupes de puces', () => {
    for (const utility of ['rounded-[var(--radius-sm)]', 'border', 'border-line', 'p-0.5']) {
      expect(LOGIN_GROUP.className.split(/\s+/), utility).toContain(utility);
    }
  });

  it('reste un groupe nomme, et non deux boutons cote a cote', () => {
    expect(LOGIN_GROUP.tag).toBe('div');
    expect(LOGIN_GROUP.attrs).toContain('role="group"');
  });

  it('dessine ses deux langues avec Chip, et non avec une copie de ses classes', () => {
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
