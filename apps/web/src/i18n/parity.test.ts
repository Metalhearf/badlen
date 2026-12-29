// @vitest-environment node
// Nothing here renders, so nothing here needs a browser. Building one costs about a
// second and a half per file on a busy machine and buys this file nothing.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { sources, tree } from '../test/sources';

/**
 * The two languages, kept level.
 *
 * French and English live side by side in locales/<lng>/<ns>.json and nothing in
 * the build looks at both at once: i18next silently falls back to French for a key
 * English is missing, so a drift shows up as a French word in an English screen
 * and never as an error. These tests are the thing that looks at both.
 *
 * They check four different ways of drifting apart, because they are found by
 * four different means: a key on one side only, an interpolation slot that lost
 * its twin, a French value copy-pasted into the English file, and a visible string
 * that never reached a locale file at all.
 */

const LOCALES_DIR = join(__dirname, 'locales');

type Json = string | number | boolean | null | Json[] | { [k: string]: Json };

const read = (lng: string, ns: string): Record<string, Json> =>
  JSON.parse(readFileSync(join(LOCALES_DIR, lng, `${ns}.json`), 'utf8')) as Record<string, Json>;

const namespaces = (lng: string) =>
  tree(join(LOCALES_DIR, lng), (f) => f.endsWith('.json'))
    .map(({ file }) => file.replace(/\.json$/, ''))
    .sort();

/**
 * Flattens to `a.b.c` leaves. An array is a leaf, not a branch: the glossary
 * aliases are the words each language needs to recognise, and French needs more of
 * them than English for the same entry. Their count carries no meaning.
 */
function flatten(value: Json, prefix = ''): [string, Json][] {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return [[prefix, value]];
  return Object.entries(value).flatMap(([k, v]) => flatten(v, prefix ? `${prefix}.${k}` : k));
}

const NS = namespaces('fr');

describe('locale files', () => {
  it('exist in both languages, the same ones', () => {
    expect(namespaces('en')).toEqual(NS);
  });

  it.each(NS)('%s carries the same keys on both sides', (ns) => {
    const fr = flatten(read('fr', ns)).map(([k]) => k);
    const en = flatten(read('en', ns)).map(([k]) => k);
    expect(en.filter((k) => !fr.includes(k))).toEqual([]);
    expect(fr.filter((k) => !en.includes(k))).toEqual([]);
  });

  /**
   * A file may write a key flat, `"a.b": "…"`, or nested, `"a": { "b": "…" }`, and
   * both reach i18next as `a.b`. Writing the same key both ways in one file gives it
   * two values, and the nested one wins in silence: settings.json carried an English
   * `preferences.appearance.help` twice, with two different sentences, and the flat
   * one was dead on screen for as long as nobody compared them. The tests above
   * cannot see it, because flattening then building an object drops the loser.
   */
  it.each(NS)('%s writes each key once, flat or nested but not both', (ns) => {
    for (const lng of ['fr', 'en']) {
      const keys = flatten(read(lng, ns)).map(([k]) => k);
      const twice = keys.filter((k, i) => keys.indexOf(k) !== i);
      expect(`${lng}/${ns}: ${twice.join(', ')}`).toBe(`${lng}/${ns}: `);
    }
  });

  it.each(NS)('%s keeps the same interpolation slots and shapes', (ns) => {
    const fr = Object.fromEntries(flatten(read('fr', ns)));
    const en = Object.fromEntries(flatten(read('en', ns)));
    // `{{count, number}}` and `{{count}}` name the same value: the formatter is
    // not part of the contract, the variable is.
    const slots = (s: string) =>
      [...s.matchAll(/\{\{([^}]+)\}\}/g)]
        .map((m) => m[1]!.split(',')[0]!.trim())
        .sort()
        .join(', ');

    for (const key of Object.keys(fr)) {
      const a = fr[key];
      const b = en[key];
      if (typeof a === 'string' && typeof b === 'string') {
        expect(`${key}: ${slots(a)}`).toBe(`${key}: ${slots(b)}`);
        // An empty value renders as an empty screen, not as a missing key.
        expect(`${key} fr: ${a.trim() === '' ? 'empty' : 'filled'}`).toBe(`${key} fr: filled`);
        expect(`${key} en: ${b.trim() === '' ? 'empty' : 'filled'}`).toBe(`${key} en: filled`);
      } else {
        expect(`${key}: ${Array.isArray(a) ? 'array' : typeof a}`).toBe(
          `${key}: ${Array.isArray(b) ? 'array' : typeof b}`,
        );
      }
    }
  });

  it.each(NS)('%s declares the same plural families on both sides', (ns) => {
    const family = (o: Record<string, Json>) =>
      [
        ...new Set(
          flatten(o)
            .map(([k]) => k)
            .filter((k) => /_(zero|one|two|few|many|other)$/.test(k))
            .map((k) => k.replace(/_(zero|one|two|few|many|other)$/, '')),
        ),
      ].sort();
    expect(family(read('en', ns))).toEqual(family(read('fr', ns)));
  });
});

/**
 * Words that read the same in both languages, so the English file legitimately
 * repeats the French one. Everything else that is identical is the drift this
 * catches: someone added a key, filled French, and copied it across to make the
 * build stop complaining.
 *
 * The course chapter slugs are in here for a different reason: they are URLs, in
 * the reader's bookmarks, and they stay French on purpose.
 */
const IDENTICAL_ON_PURPOSE = new Set(
  [
    // "Adoption" is the same word; the other two are only placeholders around a sign.
    'timeline:type.family.adoption',
    'timeline:when.until',
    'timeline:upcoming.dateIn',
    'timeline:form.type',
    'timeline:form.date',
    'timeline:suggestions.title',
    'advice:category.diversification',
    // "Port", the TCP one, on the mail server form. The same word in both languages.
    'settings:admin.smtp.port',
    // "Proportions", the same word in both languages.
    'settings:shareLink.mode.proportions',
    'advice:category.crypto',
    // The top of the three levels the advice filter offers. One word in both languages,
    // and the one the reader of either is asked to act on: the level has to say "look at
    // this" without sounding like an alarm, which nothing arriving in a wealth tracker
    // deserves.
    'advice:severity.warning',
    'advice:pyramid.horizon',
    'advice:pyramid.levels.stocks.horizon',
    'advice:pyramid.levels.property.horizon',
    'advice:pyramid.levels.exotic.examples.1',
    'analytics:evolution.contrib.gains',
    'analytics:evolution.monthly.months.9',
    'analytics:evolution.monthly.months.10',
    'analytics:evolution.monthly.scalePos',
    'analytics:projections.title',
    'analytics:projections.scenarioMid',
    'analytics:performance.title',
    // The six regulated savings products, named by the French law that creates them.
    // A reader of either language picks the name printed on their own statement, and
    // translating "Livret A" would be inventing a product nobody holds.
    'wealth:accounts.savingsProduct.livret_a',
    'wealth:accounts.savingsProduct.ldds',
    'wealth:accounts.savingsProduct.lep',
    'wealth:accounts.savingsProduct.livret_jeune',
    'wealth:accounts.savingsProduct.pel',
    'wealth:accounts.savingsProduct.cel',
    'common:nav.budget',
    'common:nav.code',
    'common:nav.performance',
    'common:nav.progression',
    'common:nav.projections',
    'common:nav.concepts',
    'common:nav.docs',
    'common:menu.admin',
    'common:menu.drawer',
    // "Version 0.2.0": the word and the number are the same in both languages.
    'common:whatsNew.version',
    // The month's letter in the pattern a date box spells out. `MM` in French and `MM`
    // in English, where the day's and the year's letters beside it are not.
    'common:date.month',
    'course:percent',
    'course:chapters.0.slug',
    'course:chapters.1.slug',
    'course:chapters.2.slug',
    'course:chapters.3.slug',
    'course:chapters.4.slug',
    'course:chapters.5.slug',
    'course:chapters.6.slug',
    'course:chapters.7.slug',
    'learn:tabs.concepts',
    'learn:glossary.list.25.term',
    // The label on the palette row. Same word in both languages, and the entries
    // under it are proper nouns the app never translates, so they carry no key.
    // "Horizon" is the same word in both languages, and the two tool calculators
    // already carry it under their own keys just below.
    'goals:goal.form.horizon',
    // The words a screen reader hears around a chart's figures: the same in both languages.
    'common:chart.date',
    'common:chart.horizon',
    'common:chart.point',
    'common:chart.part',
    // The frame around an account and its value: a name, an institution and an amount,
    // none of them words. The same three in the same order in both languages.
    'goals:picker.value',
    'goals:picker.valueNoInstitution',
    // The same frame without the amount, which a project row and the cushion band use:
    // the line above them already writes what the accounts hold together.
    'goals:picker.named',
    // The tooltip on one mark of the icon grid. Same word in both languages.
    'goals:icons.TreePine',
    'settings:preferences.skin.label',
    // Satin, the cloth, is spelled the same in both languages; the three other choices of
    // the row and its label and help text were translated in the same pass.
    'settings:preferences.gradient.satin',
    // The rightmost column header of the categorisation rules table. Same word in
    // both languages, as it was when the table lived on its own page.
    'settings:categories.table.action',
    'pages:transactions.form.date',
    // The label on the free-text field of an operation. Same word in both languages.
    'pages:transactions.form.note',
    // The fifth column of the operations table, the one holding its buttons. Same word
    // in both languages, and the sibling `settings:categories.table.action` above says
    // the same thing about the same column of another table. Nobody sees any of the
    // five: the header row is `sr-only`, and exists so a screen reader can announce a
    // cell as "column header, value".
    'pages:transactions.colActions',
    'pages:budget.title',
    'pages:budget.recurring.total',
    'progress:tiers.4.name',
    'realEstate:sheet.sections.options',
    'realEstate:sheet.description',
    'realEstate:sheet.garages',
    'realEstate:sheet.type.parking',
    'settings:about.application',
    // Not a sentence any more but the frame around one: the words come from
    // common:app.tagline, which is translated, so the frame is the same on both sides.
    'settings:about.applicationValue',
    'settings:about.version',
    'settings:tabs.administration',
    // The channels are product names, and the example address is a path, not a sentence.
    'settings:tabs.notifications',
    'settings:notifications.channels.ntfy',
    'settings:notifications.channels.webhook',
    'settings:notifications.placeholder.webhook',
    'settings:admin.sessions_one',
    'settings:admin.sessions_other',
    // The heading over the list of texts a dated schedule comes from, which is the same
    // word in both languages.
    'tools:common.sources',
    'tools:inflation.field.horizon',
    // Two one-word labels of the Monte Carlo simulator. "Horizon" and "Inflation" are
    // the same word in both languages, as the two entries around this one already are.
    'tools:monteCarlo.controls.horizon',
    'tools:monteCarlo.assumptions.inflationTerm',
    // The pill beside Gross and Contributions on the gross-to-net calculator, the two of
    // which were translated in the same pass. The four payslip lines that used to sit
    // here, the sigles APEC, CEG and CET, left with the payslip table itself.
    'tools:netSalary.pill.net',
    // The same word again, on the button that says which figure of the payslip the
    // salary-against-prices tool is being typed: "Net" in both languages, beside a
    // Brut/Gross that is not, and the two were written in the same pass.
    'tools:salaryInflation.basis.net',
    'tools:savings.field.horizon',
    'tools:savings.tooltipCapital',
    'tools:budget.node.budget',
    'tools:budget.seed.restaurants',
    'wealth:perf.sharpe.label',
    'wealth:addCryptoWallet.institutionPlaceholder',
    'wealth:addManual.type',
    'wealth:addManual.institutionPlaceholder',
    // The account sheet's own three. The placeholder names two banks, like the four
    // above it; IBAN and BIC are the ISO acronyms, spelled the same in both languages
    // and in every other one that uses them.
    'wealth:accounts.sheet.institutionPlaceholder',
    'wealth:accounts.sheet.iban',
    'wealth:accounts.sheet.bic',
    'wealth:positions.kind.etf',
    'wealth:positions.kind.crypto',
    'wealth:balances.date',
    // The label on the net of a month of movements. Same word in both languages, like
    // the column header of the rules table above.
    'wealth:accounts.movements.net',
    'wealth:statement.map.date',
    'wealth:positions.lotDate',
    'wealth:positions.lotType',
    'wealth:positions.lotEdit.actions',
    // Not a sentence but the frame around two proper nouns: the security and the account
    // holding it, in that order, which is what tells two lines of the same fund apart in
    // the list an order is recorded onto.
    'wealth:accounts.movements.order.lineIn',
    'wealth:positions.composition',
    'wealth:positions.sector.communication_services',
    'wealth:allocation.title',
    'wealth:add.tiles.pea.title',
    'wealth:add.tiles.crowdlending.title',
    'wealth:add.tiles.crypto.title',
    'wealth:add.addObject.cat.art',
    'wealth:add.addObject.cat.collection',
    // The heading of the first row of that first tab. The eleven sentences under it
    // are translated.
    'wealth:accounts.perf.title',
    // One of the six chips that name what the card beside them is showing. The word is
    // the same in both languages, and the five it sits with, Répartition/Split, Par
    // ligne/By line, Par secteur/By sector, Fiscalité/Tax, and the sentence that labels
    // the group, were all translated in the same pass.
    'wealth:accounts.views.perf',
    // The caption inside the distribution ring. "Total" is the same word in both
    // languages, and the caption it alternates with on a category of debts, Dû
    // against Owed, is not: the pair was looked at together.
    'wealth:accounts.dist.total',
    // Two of the labels on the table of assets. Each is the same word in both
    // languages, and they sit in a block of sixteen where the ones that are not
    // (Répartition/Share, Plus-value/Gain, Rechercher/Search) were translated in the
    // same pass, which is what says these two were looked at rather than skipped.
    'wealth:accounts.assets.colType',
    'wealth:accounts.assets.total',
    // The sigle of the time-weighted return, which is TWR in both languages: the French
    // used to write TTWR, a sigle the trade does not use and that its own tooltip
    // contradicted by spelling out "rendement pondéré dans le temps".
    'wealth:perf.ttwr.label',
  ].sort(),
);

describe('the English file is not a copy of the French one', () => {
  it.each(NS)('%s only repeats French where the word is the same', (ns) => {
    const fr = Object.fromEntries(flatten(read('fr', ns)));
    const en = Object.fromEntries(flatten(read('en', ns)));
    const repeated = Object.keys(fr).filter(
      (k) =>
        typeof fr[k] === 'string' &&
        fr[k] === en[k] &&
        /\p{Letter}/u.test(fr[k]) &&
        !IDENTICAL_ON_PURPOSE.has(`${ns}:${k}`),
    );
    expect(repeated).toEqual([]);
  });

  /**
   * French tax vocabulary has no English equivalent, so the course and the glossary
   * name it and gloss it in brackets. Nowhere else has any business carrying a
   * French accent in an English string.
   */
  it.each(NS.filter((ns) => ns !== 'course' && ns !== 'learn'))(
    '%s keeps French spelling out of the English file',
    (ns) => {
      const accented = flatten(read('en', ns)).filter(
        ([, v]) => typeof v === 'string' && /[éèêëàâçùûôîïœ]/i.test(v),
      );
      expect(accented.map(([k]) => k)).toEqual([]);
    },
  );
});

/* -------------------------------------------------------------------------- */

/**
 * Strings that are visible and yet legitimately hard-coded: the product name, and
 * a placeholder listing ticker symbols, which are not words in any language.
 */
const NOT_TRANSLATABLE = new Set([
  'Badlen',
  'BTC, ETH, SOL, ADA…',
  'AGPL-3.0',
  'github.com/Metalhearf/badlen',
  'xxxx-xxxx',
  // ISO 6166's own name, the same in both languages, as the ETF form's field label.
  'ISIN',
  // An example BIC in the account sheet's field, spelled the way ISO 9362 spells one:
  // four letters of bank, two of country, two of place, three of branch. It reads as a
  // word to the scanner and is one in no language, exactly like the tickers above.
  'TOUCFR0PXXX',
  // The two example values in the mail server form, in the reserved example.net of
  // RFC 2606. A hostname and an address are the same string in either language, and
  // what they teach is the shape: a bare host and not a URL, an address and not a name.
  'smtp.example.net',
  'badlen@example.net',
]);

/**
 * A word a reader would read, as opposed to a number, a code or an identifier.
 * HTML entities are dropped first: `&nbsp;` is typography, not vocabulary.
 */
const readable = (text: string) => /\p{Letter}{3,}/u.test(text.replace(/&[a-z]+;/gi, ''));

describe('no visible string escapes the locale files', () => {
  it('finds none in the components', () => {
    const found: string[] = [];

    for (const { file: rel, text } of sources(['.tsx'])) {
      // Import lines are blanked rather than dropped so line numbers stay true.
      const lines = text
        .replace(/^import[\s\S]*?from\s+'[^']*';$/gm, (m) => m.replace(/[^\n]/g, ''))
        .split('\n');

      lines.forEach((line, i) => {
        const at = `${rel}:${i + 1}`;
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith('//') || trimmed.startsWith('*')) return;

        // Text between an opening and a closing tag, on one line:
        // <span>Archivé</span>. The closing `</` is what tells this apart from a
        // generic call like api.get<Row[]>('/rows') or a plain comparison.
        for (const m of line.matchAll(/>\s*([^<>{}\n]{2,}?)\s*<\//g)) {
          const text = m[1]!.trim();
          if (readable(text) && !NOT_TRANSLATABLE.has(text)) found.push(`${at}  ${text}`);
        }

        // Text on a line of its own, inside an element opened on the line above.
        const previous = lines[i - 1]?.trim() ?? '';
        const insideAnElement = previous.endsWith('>') && !previous.endsWith('/>');
        if (insideAnElement && !/[{}<>=;:,()[\]]/.test(trimmed)) {
          if (readable(trimmed) && !NOT_TRANSLATABLE.has(trimmed)) {
            found.push(`${at}  ${trimmed}`);
          }
        }

        // Attributes a screen reader or the reader themselves ends up reading.
        for (const m of line.matchAll(
          /\b(placeholder|title|aria-label|alt)=(?:"([^"{}]*)"|'([^'{}]*)')/g,
        )) {
          const text = (m[2] ?? m[3] ?? '').trim();
          if (readable(text) && !NOT_TRANSLATABLE.has(text)) {
            found.push(`${at}  ${m[1]}="${text}"`);
          }
        }

        // The same words, written as a default in a component's signature rather than
        // in JSX: `placeholder = 'JJ/MM/AAAA',`. The matchers above cannot see those,
        // and a default is what every call site that passes nothing ends up showing:
        // which is how ten date fields spelled their pattern in French to an English
        // reader for as long as nobody opened the app in English.
        for (const m of line.matchAll(
          /^\s*(placeholder|title|label|alt|hint)\s*=\s*(?:"([^"]*)"|'([^']*)')\s*,?\s*$/g,
        )) {
          const text = (m[2] ?? m[3] ?? '').trim();
          if (readable(text) && !NOT_TRANSLATABLE.has(text)) {
            found.push(`${at}  ${m[1]} = ${JSON.stringify(text)} (défaut)`);
          }
        }
      });
    }

    expect(found).toEqual([]);
  });
});
