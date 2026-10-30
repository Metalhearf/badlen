import { existsSync, readFileSync } from 'node:fs';
import { DEFAULT_SKIN } from '../../../apps/web/src/theme/skins';

export { SKINS } from '../../../apps/web/src/theme/skins';

/**
 * The application's twelve palettes, read out of `apps/web/src/index.css` at build time and
 * scoped to what this site draws as the product: a copied palette would go wrong on the
 * first change.
 *
 * Taken: everything between Tailwind's import and `@theme inline`, comments stripped; not
 * the type scale, the border rules or a second `@import 'tailwindcss'`. Those two markers
 * move least; a build that cannot find them stops rather than ship a colourless page.
 *
 * Every selector gains `.badlen-ui`: this site's own `src/styles/tokens.css` names some of
 * the same tokens (`--ink`, `--line`) for other colours. One class each, so specificities
 * keep the application's order. `data-skin` and `data-theme` are written by `Boot.astro`.
 */
const SOURCE = new URL('apps/web/src/index.css', repository());

/**
 * The repository root, climbed to rather than counted: once bundled, this module runs from
 * `site/dist/.prerender/chunks/`, a different depth than its source.
 */
function repository(): URL {
  for (let dir = new URL('./', import.meta.url); dir.pathname !== '/'; dir = new URL('../', dir)) {
    if (existsSync(new URL('pnpm-workspace.yaml', dir))) return dir;
  }
  throw new Error('No pnpm-workspace.yaml above this module: run it from inside the repository.');
}

/** The line the palettes begin after, and the line they end before. */
const FROM = "@import 'tailwindcss';";
const UNTIL = '@theme inline {';

/** The class the palettes are scoped to. Everything drawn as the product carries it. */
export const SKIN_SCOPE = 'badlen-ui';

/** The class one picker entry's swatch carries, painted by `SKIN_SWATCH_CSS`. */
export const SWATCH_SCOPE = 'skin-swatch';

/**
 * Which palette the front page opens on: the application's default, what a newcomer to
 * Badlen sees. Any id in `apps/web/src/theme/skins.ts` can stand here.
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
  // The prose between the blocks is weight on every page of this site.
  return css.slice(from + FROM.length, until).replace(/\/\*[\s\S]*?\*\//g, '');
}

/** Every selector of the slice, scoped; blank lines left by stripped comments go too. */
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
 * The same palettes reduced to the two colours a picker entry shows, on the swatch itself:
 * `SKIN_CSS` needs an ancestor carrying `data-skin`, which an `<option>` lacks, and weighs
 * 17 kB on a bar shown on three pages. A selector rewrite, not a hex table, keeping the
 * stylesheet's order and weights.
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
