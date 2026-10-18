import { readFileSync } from 'node:fs';
import { DEFAULT_SKIN } from '../../../../apps/web/src/theme/skins';

export { SKINS } from '../../../../apps/web/src/theme/skins';

/**
 * The application's twelve palettes, read out of the application's own stylesheet at build
 * time and scoped to the elements of this site that are drawn as the product.
 *
 * The front page shows a panel of Badlen and lets a reader change its skin. A panel painted
 * in colours copied into this repository would be a drawing of the product, and it would be
 * wrong on the first palette anyone touched. So nothing is copied: `apps/web/src/index.css`
 * is the one place a palette is described, and this reads the part of it that describes
 * them.
 *
 * ## What is taken, and what is left
 *
 * Everything between Tailwind's import and `@theme inline`, which is the palettes and the
 * comments between them, stripped. What is left behind is the half of that file that is not
 * colour: Tailwind itself, the type scale, the unlayered border rules, the component
 * classes. None of it has anything to say to one panel, and `@import 'tailwindcss'` inside
 * it would land a second reset on a page that already has one.
 *
 * The two markers are the two lines of that file least likely to move, and deliberately not
 * the name of a palette: the default one is a product decision that changes. A build that
 * cannot find either marker stops rather than shipping a page with no colour, which is the
 * whole of the maintenance this costs -- a palette added, removed or recoloured in the
 * application reaches this page on the next build with nothing to do here.
 *
 * ## Why every selector gains a class
 *
 * This site has a palette of its own -- `src/styles/tokens.css`, which dresses both halves
 * of it -- and the two name some of the same tokens (`--ink`, `--line`) for different
 * colours. Dropped on `:root`, the application's palette would repaint the whole page.
 * So every selector is scoped to `.badlen-ui`, the class the panel carries, and the colour
 * stops at its edge.
 *
 * Each selector gains exactly one class, so their specificities keep the order they have in
 * the application: the generic dark block beats the default, a skin beats the generic dark
 * block, and a skin's own dark block beats everything. `data-skin` and `data-theme` are read
 * from the document, which is where `Boot.astro` writes them.
 */
const SOURCE = new URL('../../../../apps/web/src/index.css', import.meta.url);

/** The line the palettes begin after, and the line they end before. */
const FROM = "@import 'tailwindcss';";
const UNTIL = '@theme inline {';

/** The class the palettes are scoped to. Everything drawn as the product carries it. */
export const SKIN_SCOPE = 'badlen-ui';

/**
 * The class one entry's swatch carries, painted by `SKIN_SWATCH_CSS` at the foot of this
 * file. `SkinPicker.astro` draws it.
 */
export const SWATCH_SCOPE = 'skin-swatch';

/**
 * Which palette the front page opens on, and the one word to change to open on another.
 *
 * The application's own default, so the page shows what a reader meeting Badlen for the
 * first time would see rather than a palette this site picked for itself. Any of the
 * twelve ids in `apps/web/src/theme/skins.ts` can stand here instead.
 */
export const SITE_SKIN: string = DEFAULT_SKIN;

function palettes(): string {
  const css = readFileSync(SOURCE, 'utf8');
  const from = css.indexOf(FROM);
  const until = css.indexOf(UNTIL);
  if (from === -1 || until === -1 || until < from) {
    throw new Error(
      `${SOURCE.pathname} no longer holds its palette blocks between "${FROM}" and ` +
        `"${UNTIL}". The front page draws the product in them; point this slice at where ` +
        'they moved.',
    );
  }
  // The prose between the blocks says why each token exists, which is worth reading in the
  // application and is weight on every page of this site.
  return css.slice(from + FROM.length, until).replace(/\/\*[\s\S]*?\*\//g, '');
}

/**
 * Every selector of the slice, scoped. A declaration carries no brace, so only the rules
 * are rewritten, and the blank lines the stripped comments left behind go with them.
 */
export const SKIN_CSS = palettes()
  .replace(
    /(^|\})([^{}]*)\{/g,
    (_whole, close: string, selectors: string) =>
      `${close}\n${selectors
        .split(',')
        .map((selector) => `${selector.trim()} .${SKIN_SCOPE}`)
        .join(',\n')} {`,
  )
  .replace(/^[ \t]+$/gm, '')
  .replace(/\n{2,}/g, '\n')
  .trim();

/**
 * The same palettes once more, reduced to the two colours one entry of the picker's list
 * shows, and attached to the swatch rather than to a ground around it.
 *
 * `SKIN_CSS` above cannot do this job. Its selectors are the stylesheet's own, so a swatch
 * painted by them needs an ancestor carrying `data-skin` and, for the night half of a
 * palette, that same ancestor carrying `data-theme` too -- which inside an `<option>` is
 * nobody. And it is 17 kB, injected by the front page alone, while the bar that opens the
 * list stands on three pages.
 *
 * So the skin moves onto the swatch and the appearance stays on the document: a selector
 * rewrite, not a table of hex values, and the slice is still read from
 * `apps/web/src/index.css`. The order of the four kinds of block is the stylesheet's and
 * so are their weights -- base, the generic night, a palette, a palette's own night --
 * which is why a recoloured palette still reaches this list on the next build.
 */
export const SKIN_SWATCH_CSS = [...palettes().matchAll(/([^{}]+)\{([^{}]*)\}/g)]
  .map(([, selectors, body]) => {
    const shown = [...body!.matchAll(/(--(?:brand|paper))\s*:\s*([^;]+);/g)]
      .map(([, name, value]) => `${name}: ${value!.trim()}`)
      .join('; ');
    if (!shown) return '';
    const where = selectors!
      .split(',')
      .map((one) => {
        const skin = /\[data-skin='[^']+'\]/.exec(one)?.[0] ?? '';
        const mode = /\[data-theme='[^']+'\]/.exec(one)?.[0] ?? '';
        return `${mode && `${mode} `}.${SWATCH_SCOPE}${skin}`;
      })
      .join(', ');
    return `${where} { ${shown} }`;
  })
  .filter(Boolean)
  .join('\n');
