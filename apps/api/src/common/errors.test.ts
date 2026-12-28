import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { BadRequestException, ValidationPipe, type ValidationError } from '@nestjs/common';
import { msg, msgWith } from './errors';
import { currentLocale, localeContext, runWithLocale } from './request-locale';
import { tree } from './sources';
import { AnalyticsQueryDto, PerformanceQueryDto } from '../analytics/dto';
import { BudgetQueryDto, BudgetSeriesQueryDto } from '../budget/dto';
import { ListTransactionsQueryDto, RuleSuggestionQueryDto } from '../transactions/dto';
import { RemoveCategoryQueryDto } from '../categories/categories.controller';
import { PreviewAutoCategorizeQueryDto } from '../transactions/transactions.controller';
import { ListMovementsQueryDto } from '../movements/dto';
import { SuggestionPageQueryDto } from '../timeline/dto';

describe('user-facing messages', () => {
  it('falls back to French outside a request', () => {
    expect(currentLocale()).toBe('fr');
    expect(msg('account.notFound')).toBe('Compte introuvable');
  });

  it('follows the locale of the request being served', () => {
    runWithLocale('en', () => {
      expect(msg('account.notFound')).toBe('Account not found');
      expect(msg('auth.invalidCode')).toBe('Invalid code');
    });
    runWithLocale('fr', () => {
      expect(msg('auth.invalidCode')).toBe('Code invalide');
    });
  });

  it('quotes the offending value in either language', () => {
    runWithLocale('en', () => {
      expect(msgWith('asset.invalidIsin', 'FR00X')).toBe('Invalid ISIN: FR00X');
    });
    runWithLocale('fr', () => {
      expect(msgWith('asset.invalidIsin', 'FR00X')).toBe('ISIN invalide\u202f: FR00X');
    });
  });

  it('accepts an explicit locale, for text composed outside a request', () => {
    expect(msg('user.notFound', 'en')).toBe('User not found');
  });
});

describe('locale middleware', () => {
  const run = (query: Record<string, unknown>, headers: Record<string, unknown> = {}) => {
    let seen: string | undefined;
    const next = vi.fn(() => {
      seen = currentLocale();
    });
    // Only `query` and `headers` are read; the rest of the request is irrelevant.
    localeContext()({ query, headers } as never, {} as never, next);
    expect(next).toHaveBeenCalledOnce();
    return seen;
  };

  it('prefers the explicit lang parameter', () => {
    expect(run({ lang: 'en' })).toBe('en');
    expect(run({ lang: 'fr' }, { 'accept-language': 'en-GB' })).toBe('fr');
  });

  it('falls back to Accept-Language, then to French', () => {
    expect(run({}, { 'accept-language': 'en-GB,en;q=0.9' })).toBe('en');
    expect(run({}, { 'accept-language': 'de-DE' })).toBe('fr');
    expect(run({})).toBe('fr');
  });
});

/**
 * Where each of the middleware's two sources really comes from.
 *
 * `Accept-Language` is not the browser's own guess and `?lang=` is not what the web app
 * sends: the app sets the header itself, on every request, from the language the reader
 * picked, and it sends `?lang=` on three calls only, since the two whose query DTO does
 * not declare it could not. These cases hold that sentence to the sources it names.
 *
 * A handler that narrows the parameter itself and stops there ignores the source that
 * actually carries the language, which makes a page French in an English interface.
 * `currentLocale()` is the only door.
 */
describe('what the request locale is really resolved from', () => {
  const REPO = join(__dirname, '..', '..', '..', '..');
  const WEB_SRC = join(REPO, 'apps', 'web', 'src');
  const API_SRC = join(__dirname, '..');

  const sources = (root: string) =>
    tree(root, (file) => /\.tsx?$/.test(file) && !file.includes('.test.'));

  // Comments are stripped before any of the scans below: this very file and the
  // docblock they hold to account both quote the shapes being counted.
  const stripped = (text: string): string =>
    text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
  const code = (file: string): string => stripped(readFileSync(file, 'utf8'));

  it('carries the readers own choice in the header, not the browsers setting', () => {
    // One place sets it, and it sets it from the stored preference rather than from
    // anything the browser decided. A second setter would make the claim conditional.
    const setters = sources(WEB_SRC).filter(({ text }) => /Accept-Language/i.test(stripped(text)));
    expect(setters.map(({ file }) => file)).toEqual(['lib/api.ts']);
    const api = code(join(WEB_SRC, 'lib', 'api.ts'));
    expect(api).toMatch(/'Accept-Language':\s*readLangPref\(\)/);

    const preferences = code(join(WEB_SRC, 'lib', 'preferences.ts'));
    const readLangPref = /export function readLangPref\(\)[^}]*}/.exec(preferences)?.[0] ?? '';
    expect(readLangPref).toContain("readCache('lang')");
    expect(readLangPref).not.toContain('navigator');
    expect(preferences).toMatch(/lang: PREF_LANG_KEY/);
  });

  it('takes the query parameter through the middleware and nowhere else', () => {
    // The bare bindings: a route reading `lang` off the query string by name. There
    // were three, and reading the parameter was all they did: a request carrying only
    // the header answered in French. On `/recommendations` and `/v1/insights`, which
    // nothing sends the parameter to, that was the whole page. They read
    // `currentLocale()` now, which resolves the parameter first and the header second,
    // so a route resolving the language for itself is the defect and not the shape.
    const bare = sources(API_SRC)
      .filter(({ text }) => stripped(text).includes("@Query('lang')"))
      .map(({ file }) => file);
    expect(bare).toEqual([]);

    // The other spelling of the same defect, and the one the two scans above would miss:
    // a route reading the header itself rather than asking the middleware.
    const header = sources(API_SRC)
      .filter(
        ({ file, text }) =>
          file !== 'common/request-locale.ts' &&
          /headers\[['"]accept-language['"]\]/i.test(stripped(text)),
      )
      .map(({ file }) => file);
    expect(header).toEqual([]);

    // Every handler that renders a sentence asks the middleware for the language. The two
    // category ones render no sentence: they hand the language to the seeding, which
    // writes the default tree in it once and for the life of the account.
    const asks = sources(API_SRC)
      .filter(
        ({ file, text }) =>
          file.endsWith('.controller.ts') && stripped(text).includes('currentLocale()'),
      )
      .map(({ file }) => file);
    expect(asks.sort()).toEqual([
      'analytics/analytics.controller.ts',
      'api-keys/public-api.controller.ts',
      'budget/budget.controller.ts',
      'categories/categories.controller.ts',
      'insights/insights.controller.ts',
      'recommendations/recommendations.controller.ts',
      'transactions/transactions.controller.ts',
    ]);

    // The declared ones: every exported class in the API holding a `lang` property.
    // UpdatePreferencesDto is the body of PATCH /auth/me/preferences, not a query, and
    // is here so a fourth name showing up in this list is noticed.
    const declared: string[] = [];
    for (const { text } of sources(API_SRC)) {
      for (const m of stripped(text).matchAll(/export class (\w+) \{([\s\S]*?)\n\}/g)) {
        if (/^\s+(?:@[^\n]*\s)?lang\?:/m.test(m[2]!)) declared.push(m[1]!);
      }
    }
    expect(declared.sort()).toEqual([
      'AnalyticsQueryDto',
      'PerformanceQueryDto',
      'UpdatePreferencesDto',
    ]);

    // And what the browser puts it on: three calls, all of them handlers above, and the
    // letter's PDF, which the browser opens itself and so cannot send the header.
    const calls = new Set<string>();
    for (const { text } of sources(WEB_SRC)) {
      for (const m of stripped(text).matchAll(/['"`](\/[A-Za-z0-9\-/]*)\?lang=/g)) {
        calls.add(m[1]!);
      }
    }
    expect([...calls].sort()).toEqual([
      '/analytics',
      '/analytics/performance',
      '/api/hand-over/letter',
      '/insights',
    ]);
  });

  it('refuses the parameter on the eight bound queries that do not declare it', async () => {
    // Ten routes bind their query to a DTO, and they are the only places the pipe has
    // a class to validate against. Everywhere else `?lang=` is nobody's business to
    // refuse and the middleware simply reads it.
    //
    // Three of them are on `/transactions`: the list, which bound its query when it gained
    // a limit and a cursor, the merchant-rule suggestion and the preview of a rule's refile.
    // `/movements` is another of that shape, the month-by-month movements of a perimeter of
    // accounts. None of them is a route the browser ever puts `?lang=` on: they answer rows
    // and counts, not sentences. Nor is the next page of timeline suggestions, which answers rows too.
    const bound: string[] = [];
    for (const { text } of sources(API_SRC).filter((f) => f.file.endsWith('.controller.ts'))) {
      const source = stripped(text);
      const base = /@Controller\('([^']*)'\)/.exec(source)?.[1] ?? '';
      for (const m of source.matchAll(/@Query\(\)\s+\w+:\s*(\w+)/g)) bound.push(`${base}:${m[1]!}`);
    }
    expect(bound.sort()).toEqual([
      'analytics:AnalyticsQueryDto',
      'analytics:PerformanceQueryDto',
      'budget:BudgetQueryDto',
      'budget:BudgetSeriesQueryDto',
      'categories:RemoveCategoryQueryDto',
      'movements:ListMovementsQueryDto',
      'timeline:SuggestionPageQueryDto',
      'transactions:ListTransactionsQueryDto',
      'transactions:PreviewAutoCategorizeQueryDto',
      'transactions:RuleSuggestionQueryDto',
    ]);

    const refuse = async (metatype: new () => object, query: Record<string, unknown>) => {
      let refused: string[] = [];
      const pipe = new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
        exceptionFactory: (errors: ValidationError[]) => {
          refused = errors.map((e) => e.property).sort();
          return new BadRequestException(refused);
        },
      });
      await pipe.transform(query, { type: 'query', metatype }).catch(() => null);
      return refused;
    };

    // The two that declare it take it, the eight that do not name it back.
    expect(await refuse(AnalyticsQueryDto, { lang: 'en' })).toEqual([]);
    expect(await refuse(PerformanceQueryDto, { lang: 'en' })).toEqual([]);
    expect(await refuse(BudgetQueryDto, { lang: 'en' })).toEqual(['lang']);
    expect(await refuse(BudgetSeriesQueryDto, { lang: 'en' })).toEqual(['lang']);
    expect(await refuse(ListTransactionsQueryDto, { lang: 'en' })).toEqual(['lang']);
    expect(await refuse(ListMovementsQueryDto, { lang: 'en' })).toEqual(['lang']);
    expect(await refuse(RemoveCategoryQueryDto, { lang: 'en' })).toEqual(['lang']);
    expect(await refuse(PreviewAutoCategorizeQueryDto, { lang: 'en' })).toEqual(['lang']);
    expect(await refuse(SuggestionPageQueryDto, { skip: '3', floor: '1500', lang: 'en' })).toEqual([
      'lang',
    ]);
    expect(await refuse(RuleSuggestionQueryDto, { label: 'CB RELAY', lang: 'en' })).toEqual([
      'lang',
    ]);
    expect(await refuse(BudgetQueryDto, { window: '3m' })).toEqual([]);
    expect(await refuse(ListTransactionsQueryDto, { limit: '50', after: 'tx1' })).toEqual([]);
    expect(await refuse(ListMovementsQueryDto, { accounts: 'a,b', limit: '60' })).toEqual([]);
    expect(await refuse(SuggestionPageQueryDto, { skip: '3', floor: '500' })).toEqual([]);
    expect(await refuse(SuggestionPageQueryDto, { skip: '-1', floor: '700' })).toEqual([
      'floor',
      'skip',
    ]);
    expect(await refuse(RuleSuggestionQueryDto, { label: 'CB RELAY', pattern: 'RELAY' })).toEqual(
      [],
    );
  });
});
