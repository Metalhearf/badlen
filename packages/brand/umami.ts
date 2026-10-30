/**
 * The audience-measurement tag, one Umami site per origin:
 *
 *     <script is:inline defer {...umami(ID, 'badlen.fr')}></script>
 *
 * `is:inline`, or Astro re-processes the script and drops `src` and the `data-*`.
 * `stats.js`, the name this instance serves. `data-domains` is the guard: on any other
 * hostname (localhost, a copy) Umami sends nothing. `data-do-not-track` makes it honour the
 * browser's own signal; the `umami.disabled` key is the page's opt-out (OptOut.astro).
 */
export const umami = (websiteId: string, domain: string) =>
  ({
    src: 'https://umami.metalhearf.fr/stats.js',
    'data-website-id': websiteId,
    'data-domains': domain,
    'data-do-not-track': 'true',
  }) as const;
