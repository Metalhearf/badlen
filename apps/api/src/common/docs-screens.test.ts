// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { API_SRC } from './sources';
import { collectRoutes } from './controller-routes';

/** Lists the documentation writes out by hand, held against the one place the code declares each. */

const REPO = join(API_SRC, '..', '..', '..');
const read = (...path: string[]) => readFileSync(join(REPO, ...path), 'utf8');
const page = (lang: 'en' | 'fr', path: string) =>
  read('docs', 'src', 'content', 'docs', ...(lang === 'fr' ? ['fr'] : []), path);
const settingsJson = (lang: 'en' | 'fr') =>
  JSON.parse(read('apps', 'web', 'src', 'i18n', 'locales', lang, 'settings.json')) as Record<
    string,
    string
  >;

describe('the palettes Appearance names', () => {
  const declared = [...read('apps', 'web', 'src', 'theme', 'skins.ts').matchAll(/label: '(.+)'/g)]
    .map((m) => m[1]!)
    .filter((l) => l !== 'string');

  it.each(['en', 'fr'] as const)('are the declared ones, in the list order (%s)', (lang) => {
    const sentence = page(lang, 'settings-and-security/appearance.mdx').match(
      /(?:Twelve colour schemes|Douze jeux de couleurs)\s*:\s*([^.]+)\./,
    );
    expect(sentence, 'the sentence listing the palettes').toBeTruthy();
    const named = sentence![1]!.replace(/\s+/g, ' ').split(/, | and | et /);
    expect(declared.length).toBe(12);
    expect(named).toEqual(declared);
  });
});

describe('the Users card of Settings → Administration', () => {
  it.each(['en', 'fr'] as const)('names each column as the screen does (%s)', (lang) => {
    const labels = new Set(
      Object.entries(settingsJson(lang))
        .filter(([k]) => k.startsWith('admin.col'))
        .map(([, v]) => v),
    );
    const table = page(lang, 'administration/users.md').split(/^## /m)[1]!;
    const columns = [...table.matchAll(/^\| ([^|`-][^|]*?) +\|/gm)].map((m) => m[1]!).slice(1);
    expect(columns).toHaveLength(labels.size);
    expect(columns.filter((c) => !labels.has(c))).toEqual([]);
  });

  it.each(['en', 'fr'] as const)('lists every route the tab calls (%s)', (lang) => {
    const routes = collectRoutes()
      .filter((r) => r.includes(' /admin/') || r.endsWith(' /admin'))
      .map((r) => r.replace(' /', ' /api/'));
    const documented = [
      ...page(lang, 'administration/users.md').matchAll(/^\| `([A-Z]+ \/api\/admin[^`]*)`/gm),
    ].map((m) => m[1]!);
    expect(routes.length).toBeGreaterThan(5);
    expect(documented.sort()).toEqual(routes.sort());
  });
});
