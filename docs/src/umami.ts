/**
 * The audience-measurement tag, shared by Starlight's `head` option (astro.config.mjs) and
 * the front page, which writes its own `<head>`:
 *
 *     ---
 *     import { umamiAttrs } from '../umami';
 *     ---
 *     <script is:inline defer {...umamiAttrs}></script>
 *
 * `is:inline`, or Astro re-processes the script and drops `src` and the `data-*`.
 * `stats.js`, the name this instance serves. `data-domains` is the guard: on any other
 * hostname (localhost, a copy) Umami sends nothing. `data-do-not-track` makes it honour the
 * browser's own signal; the `umami.disabled` key is the page's opt-out (OptOut.astro).
 */
export const umamiAttrs = {
  src: 'https://umami.metalhearf.fr/stats.js',
  'data-website-id': '0d2b2b2d-1f0a-4182-bed0-2c0c28429b4c',
  'data-domains': 'badlen.fr',
  'data-do-not-track': 'true',
} as const;
