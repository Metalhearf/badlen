/**
 * The audience-measurement tag, in one place because two sites have to agree on it.
 *
 * Starlight owns `/docs/` and `/fr/docs/` and takes the tag through its `head` option
 * (see astro.config.mjs). The product's front page in `src/pages/` does not pass through
 * Starlight at all: it writes its own `<head>`, so it has to declare the tag itself. Both
 * read these attributes rather than carrying a copy of the website id, so the day the
 * instance moves or the id changes, one line changes.
 *
 * The front page's layout spreads them onto an inline script -- `is:inline` because Astro
 * otherwise bundles and re-processes a `<script>`, which would drop `src` and the
 * `data-*` attributes:
 *
 *     ---
 *     import { umamiAttrs } from '../umami';
 *     ---
 *     <script is:inline defer {...umamiAttrs}></script>
 *
 * `stats.js` and not the `script.js` of Umami's own documentation: the instance serves
 * the tracker under that name.
 *
 * `data-domains` is the guard. Umami matches it against `window.location.hostname` and
 * does nothing at all when it does not match, so a developer reading the site on
 * localhost or on a copy hosted anywhere else measures nothing and sends nothing. The
 * value is a comma-delimited list of hostnames without a protocol.
 */
export const umamiAttrs = {
  src: 'https://umami.metalhearf.fr/stats.js',
  'data-website-id': '0d2b2b2d-1f0a-4182-bed0-2c0c28429b4c',
  'data-domains': 'badlen.fr',
} as const;
