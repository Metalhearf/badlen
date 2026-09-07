// @vitest-environment node
// Nothing here renders: it reads the sources and the stylesheet, and does arithmetic.
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { PALETTES, contrast } from '../test/paletteContrast';

/**
 * Where a chart's hover bubble takes the colour of its words, held as a rule rather
 * than as a list of today's charts.
 *
 * Recharts' own bubble writes each item with `color: entry.color` -- the `stroke` of a
 * line or area, the `fill` of a bar -- and with a literal `#000` when the series
 * declares no colour of its own, which is what a bar coloured per `<Cell>` and a pie
 * of `<Cell>`s both do. So the amount was painted in the hue of the thing measured,
 * and the twenty-four palettes were never asked. `index.css` states the invariant that
 * breaks: the `--c-*` set are "fills and strokes, deliberately vivid against any
 * surface, and they are not ink [...] A label is never painted in one."
 *
 * Measured on `--surface`, which is the ground `TOOLTIP_CARD` paints:
 *
 * - `#000` is under 4.5:1 on the twelve dark appearances, down to 1.08:1
 *   (high-contrast dark). A black amount on a black card. This is what was read on
 *   « Frais payés par an » in tokyo-night dark.
 * - `--c-cash`, the colour of one of the two curves on Monte-Carlo's ordering chart,
 *   is under 4.5:1 in eleven of the twenty-four, down to 2.72:1 (ayu light) -- so the
 *   defect is not a dark-appearance one.
 * - `--c-real-estate`, the loan's remaining balance, in seven of them, down to
 *   2.97:1 (solarized dark).
 * - `--brand`, `--positive`, `--negative` and `--ink-faint` clear it everywhere, and
 *   not by luck: the first is identity, the last is ink, and the two polarities are
 *   held over 4.5:1 against `--surface` by `skinPreviewContrast.test.ts`. Which is
 *   exactly why the defect was invisible on thirteen of the eighteen charts.
 *
 * So the rule is not "repair a colour": it is that no chart may leave the bubble to
 * recharts' element, because that element decides the colour from the series. One
 * component owns the drawing, `ChartTooltip`, and it spends the series colour on the
 * dot and gives the words theme ink.
 *
 * Contrast is a ratio of relative luminances and nothing else, so every figure below
 * is already the greyscale answer: it does not move when the hue is taken away.
 */

/** WCAG 1.4.3: what a figure owes the reader behind it, at this size. */
const TEXT_MIN = 4.5;

const SRC = fileURLToPath(new URL('..', import.meta.url));

/** Every `.tsx` the app ships, tests excluded, as `[path relative to src, code]`. */
function sources(): [string, string][] {
  const out: [string, string][] = [];
  const walk = (dir: string) => {
    for (const entry of readdirSync(`${SRC}${dir}`, { withFileTypes: true })) {
      const path = `${dir}${entry.name}`;
      if (entry.isDirectory()) walk(`${path}/`);
      else if (entry.name.endsWith('.tsx') && !entry.name.endsWith('.test.tsx')) {
        out.push([path, readFileSync(`${SRC}${path}`, 'utf8')]);
      }
    }
  };
  walk('');
  return out;
}

/**
 * The opening tag of every `<Tooltip …>` in a file.
 *
 * Scanned brace by brace rather than matched by a regex, because a tooltip's props are
 * where this app keeps its arrow functions: `formatter={(v) => [...]}` holds a `>` and
 * a `]` and `labelFormatter` holds another, so the first `>` after `<Tooltip` is
 * halfway through an attribute. The tag ends at the first `>` reached outside every
 * brace and every string.
 */
function tooltipTags(code: string): string[] {
  const tags: string[] = [];
  for (let at = code.indexOf('<Tooltip'); at !== -1; at = code.indexOf('<Tooltip', at + 1)) {
    // `<TooltipShell` and `<TooltipRow` are this app's own components, not recharts'.
    if (!/[\s/>]/.test(code[at + 8] ?? '')) continue;
    let depth = 0;
    let quote = '';
    let i = at + 8;
    for (; i < code.length; i++) {
      const c = code[i]!;
      if (quote) {
        if (c === quote) quote = '';
        continue;
      }
      if (c === "'" || c === '"' || c === '`') quote = c;
      else if (c === '{') depth++;
      else if (c === '}') depth--;
      else if (c === '>' && depth === 0) break;
    }
    tags.push(code.slice(at, i + 1));
  }
  return tags;
}

const SOURCES = sources();
const WITH_TOOLTIPS = SOURCES.filter(([, code]) => tooltipTags(code).length > 0);

const worst = (pair: (t: Record<string, string>) => number) =>
  PALETTES.map((p) => [p.name, pair(p.tokens)] as const).reduce((low, cur) =>
    cur[1] < low[1] ? cur : low,
  );

const GROUND = '--surface';

describe("l'infobulle d'un graphique", () => {
  it('est bien cherchee la ou elle est dessinee', () => {
    // Sans cette garde, un scanner qui ne trouve plus rien rend tout le fichier vert.
    expect(WITH_TOOLTIPS.length).toBeGreaterThanOrEqual(10);
    expect(WITH_TOOLTIPS.map(([path]) => path)).toContain('pages/Fees.tsx');
  });

  it("ne laisse aucun graphique au rendu d'element de recharts", () => {
    // Le cœur de la mesure, et la seule forme qui porte sur la regle : un futur
    // graphique qui poserait un `<Tooltip>` nu reprendrait la couleur de sa serie
    // pour ecrire son montant, et c'est cette assertion qui le dirait.
    for (const [path, code] of WITH_TOOLTIPS) {
      for (const tag of tooltipTags(code)) {
        expect(tag, `${path} : ${tag.replace(/\s+/g, ' ')}`).toMatch(/\bcontent=/);
      }
    }
  });

  it('ne styles plus aucune bulle par contentStyle ni par itemStyle', () => {
    // Les deux props par lesquelles on repare une couleur au lieu de la deplacer.
    // `contentStyle` ne peut d'ailleurs pas la reparer : elle habille l'enveloppe, et
    // la couleur qui cache le montant est un style en ligne sur l'item a l'interieur.
    for (const [path, code] of SOURCES) {
      expect(code, path).not.toMatch(/\bcontentStyle=/);
      expect(code, path).not.toMatch(/\bitemStyle=/);
    }
  });
});

describe('ChartTooltip, le proprietaire du dessin', () => {
  const CODE = readFileSync(`${SRC}components/ChartTooltip.tsx`, 'utf8');
  const KIT = readFileSync(`${SRC}components/analytics/chartKit.tsx`, 'utf8');

  it('ne depense la couleur de la serie que sur la pastille, et sur aucun mot', () => {
    // Sur le code seul : le bloc de commentaire au-dessus explique justement d ou
    // recharts tire cette couleur, et le compter serait compter la prose.
    const spent = CODE.replace(/\/\*[\s\S]*?\*\//g, '')
      .split('\n')
      .filter((l) => /\bentry\.color\b/.test(l));
    expect(spent).toHaveLength(1);
    expect(spent[0]!.trim()).toMatch(/^color=\{entry\.color/);
  });

  it('emprunte la carte et la rangee de la maison, sans classes a lui', () => {
    // Une treizieme variante serait une bulle de plus a tenir en phase. Aucune classe
    // ici : tout le dessin est `TooltipShell` et `Row`, celui que l'application
    // dessinait deja a la main dans ses propres bulles (les blocs de l'allocation, la
    // courbe empilee, les creux, les calculatrices).
    expect(CODE).toMatch(/from '\.\/analytics\/chartKit'/);
    expect(CODE).not.toMatch(/className=/);
  });

  it("laisse la rangee peindre la couleur en fond d'une forme et l'encre en mots", () => {
    // Jusqu a ce que chartKit.tsx exporte ensuite : la liste de parametres de Row se
    // ferme sur un `}` en premiere colonne, donc cette accolade n est pas la fin.
    const body = /export function Row\(([\s\S]*?)(?:\n\/\*\*|\nexport |$)/.exec(KIT);
    expect(body, 'Row n est plus une fonction declaree dans chartKit.tsx').toBeTruthy();
    const row = body![1]!;
    expect(row).toContain('style={{ background: color }}');
    expect(row).toContain('text-ink-soft');
    expect(row).toContain('text-ink');
    // Et `color` ne sert a rien d'autre : ni a un mot, ni a une bordure. Restent la
    // ligne de destructuration et son type, qui ne peignent rien.
    for (const line of row.split('\n').filter((l) => /\bcolor\b/.test(l))) {
      expect(line.trim(), line.trim()).toMatch(/^(?:color,|color: string;|.*background: color)/);
    }
  });
});

describe('les vingt-quatre palettes', () => {
  it('tiennent 4.5:1 sur le montant et sur le nom de la serie', () => {
    for (const p of PALETTES) {
      expect(contrast(p.tokens['--ink']!, p.tokens[GROUND]!), p.name).toBeGreaterThanOrEqual(
        TEXT_MIN,
      );
      expect(contrast(p.tokens['--ink-soft']!, p.tokens[GROUND]!), p.name).toBeGreaterThanOrEqual(
        TEXT_MIN,
      );
    }
  });

  it('ont pour pires cas 5.61 sur le montant et 5.14 sur le nom', () => {
    // Les deux chiffres que le composant cite. Sans cette assertion, seul le plancher
    // de 4.5 est tenu et la prose vieillirait en silence.
    const montant = worst((t) => contrast(t['--ink']!, t[GROUND]!));
    expect(montant[0]).toBe('solarized dark');
    expect(Number(montant[1].toFixed(2))).toBe(5.61);

    const nom = worst((t) => contrast(t['--ink-soft']!, t[GROUND]!));
    expect(nom[0]).toBe('ayu light');
    expect(Number(nom[1].toFixed(2))).toBe(5.14);
  });

  it('disent pourquoi #000 etait illisible, et sur combien d apparences', () => {
    // Le defaut du mainteneur, chiffre : recharts ecrit `#000` des que la serie ne
    // declare pas de couleur, ce que font quatre graphiques (barres colorees par
    // `<Cell>`, camembert de `<Cell>`s).
    const sombres = PALETTES.filter((p) => contrast('#000000', p.tokens[GROUND]!) < TEXT_MIN);
    expect(sombres).toHaveLength(12);
    const pire = worst((t) => contrast('#000000', t[GROUND]!));
    expect(pire[0]).toBe('high-contrast dark');
    expect(Number(pire[1].toFixed(2))).toBe(1.08);
  });

  it("disent pourquoi une couleur de serie n'est pas une encre, clair compris", () => {
    // `index.css` l'ecrit : les `--c-*` sont des aplats et des traits, pas de l'encre.
    // Deux d'entre eux etaient l'encre d'un montant, et le pire des deux echoue en
    // clair, pas en sombre : ce n'est pas un defaut d'apparence sombre.
    const under = (token: string) =>
      PALETTES.filter((p) => contrast(p.tokens[token]!, p.tokens[GROUND]!) < TEXT_MIN).length;
    expect(under('--c-cash')).toBe(11);
    expect(under('--c-real-estate')).toBe(7);

    const cash = worst((t) => contrast(t['--c-cash']!, t[GROUND]!));
    expect(cash[0]).toBe('ayu light');
    expect(Number(cash[1].toFixed(2))).toBe(2.72);
  });

  it('disent pourquoi le defaut etait invisible sur les treize autres graphiques', () => {
    // Les quatre autres encres que recharts prenait tenaient le plancher partout, et
    // pas par chance : `--brand` est l'identite, `--ink-faint` est de l'encre, et les
    // deux polarites sont tenues au-dessus de 4.5:1 contre `--surface` par
    // `skinPreviewContrast.test.ts`. D'ou un defaut lu sur les quatre graphiques
    // sans couleur de serie et sur eux seuls.
    for (const token of ['--brand', '--positive', '--negative', '--ink-faint']) {
      const low = worst((t) => contrast(t[token]!, t[GROUND]!));
      expect(low[1], `${token} ${low[0]}`).toBeGreaterThanOrEqual(TEXT_MIN);
    }
  });
});
