import { describe, expect, it } from 'vitest';
import ts from 'typescript';
import { Decimal } from 'decimal.js';
import { AMOUNT_CEILING, fitsAmountColumn } from './decimal-input';
import { sources } from './sources';

/**
 * The guard: no amount enters this application as a JSON number.
 *
 * Money is stored as Decimal and never floats, and the one place that promise can be
 * broken without anybody noticing is a DTO: `@IsNumber() balance!: number` compiles,
 * validates, reads correctly and quietly hands Prisma a double. Nothing in the build can
 * tell such a field apart from the one declared beside it that takes a decimal string.
 *
 * So every field of every request body that could be carrying money carries
 * `@DecimalString(SHAPE)`, which takes the string form and nothing else. Anything else
 * has to be declared below with the reason it is not money, which is a sentence somebody
 * has to write rather than a check somebody can forget.
 *
 * Two nets, because a name is a weak handle: the field is caught if its NAME says money,
 * and it is caught if its declared TYPE is `number`. The first alone let `@IsInt() total`
 * and `@IsInt() valeur` through, and a guard held up by a list of English nouns breaks on
 * the next word the next contributor picks. The second is the one that cannot be worded
 * around, and it is affordable here because an API that holds money in `Decimal` has few
 * number fields at all: seventeen, twelve of which say below what they count.
 *
 * Every class with decorated properties is read, wherever it is declared, and off the
 * syntax tree. Opening the files called `dto.ts` and splitting the text on semicolons
 * misses the seven DTO classes this API declares inside their controller, so
 * `@IsNumber() amount!: number` can sit in one of them with every case here still
 * green.
 */

/** A property name that sounds like an amount, a quantity or a rate. */
const SOUNDS_LIKE_MONEY =
  /(amount|balance|price|cost|fee|tax|quantity|principal|salary|expense|rate|pct|milestone|^contributions$|^ter$)/i;

/**
 * The shapes a decimal field can be held to. One per column shape: `LOT_DECIMAL` is the
 * Decimal(38,8) of a dated lot's quantity and unit price, which keep ten decimals fewer
 * than the held quantity `QUANTITY` guards.
 */
const DECIMAL_SHAPES = ['AMOUNT', 'POSITIVE_AMOUNT', 'QUANTITY', 'PERCENT', 'LOT_DECIMAL'];

/**
 * Fields whose name sounds like money and are not, or are money that reaches its
 * column another way. One line each, with the reason: an exemption nobody can read is
 * an exemption nobody re-examines.
 */
const NOT_MONEY_ON_THIS_SURFACE: Record<string, string> = {
  'notifications/dto.ts:NotificationsDto.lowBalance':
    'An alert threshold kept in the account preferences: it is compared, never summed or stored as a balance.',
  'notifications/dto.ts:NotificationsDto.bigExpense':
    'An alert threshold kept in the account preferences: it is compared, never summed or stored as a balance.',
  'import/dto.ts:StatementTemplateDto.date':
    'Which column of a CSV statement holds the date: a position, not a figure.',
  'import/dto.ts:StatementTemplateDto.label':
    'Which column of a CSV statement holds the label: a position, not a figure.',
  'import/dto.ts:StatementTemplateDto.amount':
    'Which column of a CSV statement holds the signed amount: a position, not a figure.',
  'import/dto.ts:StatementTemplateDto.debit':
    'Which column of a CSV statement holds the money out: a position, not a figure.',
  'import/dto.ts:StatementTemplateDto.fee':
    'Which column of a CSV statement holds the fee: a position, not a figure.',
  'import/dto.ts:StatementTemplateDto.state':
    'Which column of a CSV statement holds the state of a row: a position, not a figure.',
  'import/dto.ts:StatementTemplateDto.credit':
    'Which column of a CSV statement holds the money in: a position, not a figure.',
  'accounts/dto.ts:AddHoldingDto.occurrence':
    'Which purchase of a day this call is, a rank starting at 1. A count the key surface uses to tell a second real purchase from the same call arriving twice; nothing computes money from it.',
  'accounts/dto.ts:PatchAccountDto.areaSqm':
    'Square metres of a property. Reported back as it was given; nothing multiplies a price by it.',
  'accounts/dto.ts:PatchAccountDto.builtYear': 'A year, the same kind of integer as a date.',
  'accounts/dto.ts:PatchAccountDto.loanTermMonths':
    'How many months the loan runs. It divides an amount rather than being one, and the principal and rate beside it are decimal strings.',
  'auth/dto.ts:UpdatePreferencesDto.overviewSplit':
    'Where the dashboard is split, in percent of its width, between 10 and 90. A layout figure kept in the preferences.',
  'budget/dto.ts:BudgetSeriesQueryDto.months':
    'How many months the series covers, a count in a query string.',
  'categories/categories.controller.ts:CreateRuleDto.priority':
    'The order two filing rules are tried in, an index.',
  'categories/categories.controller.ts:PatchRuleDto.priority':
    'The same index, changed on a rule already written.',
  'goals/dto.ts:CushionDto.monthsCovered':
    'A whole number of months, 0 to 12, from a slider. It multiplies `monthlyExpenses` inside a Decimal, where an integer that small is exact; the amount it implies is computed server-side and never travels.',
  'hand-over/dto.ts:RelayDto.silenceDays':
    'Days without a sign of life before the first reminder, one of three counts.',
  'share-links/dto.ts:CreateShareLinkDto.days':
    'How long a read-only link lasts, one of three counts of days.',
  'goals/dto.ts:CreateGoalDto.horizonMonths': 'How many months to the target date, a count.',
  'goals/dto.ts:PatchGoalDto.horizonMonths':
    'The same count on the repair route, where null clears it.',
  'mail/dto.ts:SmtpSettingsDto.port': 'A TCP port of the mail server, 1 to 65535.',
  'movements/dto.ts:ListMovementsQueryDto.limit': 'A page size.',
  'timeline/dto.ts:SuggestionPageQueryDto.skip': 'How many suggestions the reader has paged past.',
  'timeline/dto.ts:SuggestionPageQueryDto.floor':
    'Which of the fixed floors to page under, picked from a list; never summed or stored.',
  'profile/dto.ts:SituationDto.dependents': 'A count of people in the household.',
  'profile/dto.ts:SituationDto.retirementAge': 'An age in years.',
  'transactions/dto.ts:ListTransactionsQueryDto.limit': 'A page size.',
  'profile/dto.ts:SituationDto.salary':
    'Kept in the investorProfile JSON blob, read by the browser for one client-side ratio, never summed into a total and never written to a Decimal column.',
  'profile/dto.ts:SituationDto.fixedExpenses': 'Same JSON blob, same single ratio, same reason.',
  'profile/dto.ts:SituationDto.taxRate':
    'A rate the reader states about themselves, in the same JSON blob; nothing computes money from it server-side.',
  'analytics/dto.ts:AnalyticsQueryDto.rate':
    'A growth rate in a query string, used to project a milestone date and stored nowhere.',
  'analytics/dto.ts:PerformanceQueryDto.rate':
    'The risk-free rate of the Sharpe ratio, same query surface, stored nowhere.',
  'import/dto.ts:StagedItemDto.amount':
    'The import surface, deliberately out of scope; already a string, and the shapes are checked against the canonical zod schema in packages/shared before anything is written.',
  'import/dto.ts:StagedItemDto.fee': 'Same import surface, same canonical schema.',
  'import/dto.ts:StagedItemDto.tax': 'Same import surface, same canonical schema.',
};

interface Field {
  key: string;
  type: string;
  decorators: string;
}

/**
 * Every declared property of every class that decorates at least one of its properties.
 *
 * That shape is what a request body is in this codebase, and it is the whole of the net:
 * a class is a node whatever the file is called, so a DTO moved into a controller, a
 * service or a module is read here exactly as one in `dto.ts` is.
 *
 * Parsed once: six cases ask for this list, and six syntax trees of the whole API is
 * seconds of work on a loaded machine, which is the five-second budget of a case.
 */
let parsed: Field[] | null = null;

function everyField(): Field[] {
  if (parsed) return parsed;
  const out: Field[] = [];
  for (const { file, text } of sources()) {
    const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
    const visit = (node: ts.Node) => {
      if (ts.isClassDeclaration(node) && node.name) {
        const properties = node.members.filter(ts.isPropertyDeclaration);
        const decorated = properties.filter((p) => (ts.getDecorators(p) ?? []).length > 0);
        if (decorated.length > 0)
          for (const property of properties) {
            if (!ts.isIdentifier(property.name)) continue;
            out.push({
              key: `${file}:${node.name.text}.${property.name.text}`,
              type: property.type ? property.type.getText(source) : '',
              decorators: (ts.getDecorators(property) ?? [])
                .map((d) => d.getText(source))
                .join(' ')
                .replace(/\s+/g, ' '),
            });
          }
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
  }
  parsed = out;
  return out;
}

/**
 * The fields to hold to the rule: named like an amount and not a flag, or declared as a
 * number whatever they are called.
 *
 * `amountsHidden` is the reason for the first half's second clause, and a boolean is the
 * one type that can never be carrying a value; excluding it by type rather than by name
 * means the next preference called `amountsRounded` does not need an exemption either.
 */
function guardedFields(): Field[] {
  return everyField().filter(
    (f) =>
      (SOUNDS_LIKE_MONEY.test(f.key.split('.').pop()!) && !/^boolean/.test(f.type)) ||
      /\bnumber\b/.test(f.type),
  );
}

/**
 * The ten money fields most at risk of drifting back to a JSON number, by name: the list
 * is what a reader checks a change against rather than "the tests pass".
 *
 * They are not the creation routes and the others the repair ones: three of the ten are
 * on `PATCH /accounts/:id`, which repairs. The case below asserts none of them is
 * tolerant, which is the only thing this list is for.
 */
const ONCE_TOLERATED_A_JSON_NUMBER = [
  'accounts/dto.ts:AddBalanceDto.balance',
  'accounts/dto.ts:AddCryptoHoldingDto.costBasis',
  'accounts/dto.ts:AddCryptoHoldingDto.quantity',
  'accounts/dto.ts:AddHoldingDto.costBasis',
  'accounts/dto.ts:AddHoldingDto.feesTotal',
  'accounts/dto.ts:AddHoldingDto.quantity',
  'accounts/dto.ts:AddHoldingDto.ter',
  'accounts/dto.ts:PatchAccountDto.costBasis',
  'accounts/dto.ts:PatchAccountDto.loanOriginalPrincipal',
  'accounts/dto.ts:PatchAccountDto.loanRatePct',
];

/**
 * Both decorators count. `ClearableDecimalString` is the same pattern with the empty
 * string allowed through, for a column the reader is allowed to blank again; reading only
 * the first name would have left every clearable amount looking unguarded, and the two
 * that exist were only passing because their names said nothing about money.
 */
const takesADecimalString = (decorators: string): boolean =>
  DECIMAL_SHAPES.some(
    (shape) =>
      decorators.includes(`@DecimalString(${shape})`) ||
      decorators.includes(`@ClearableDecimalString(${shape})`),
  );

describe('The guard: no amount comes in as a number', () => {
  it('really finds the fields it claims to watch', () => {
    // A scanner that silently matched nothing would pass every assertion below.
    const keys = guardedFields().map((f) => f.key);
    expect(keys).toContain('accounts/dto.ts:AddBalanceDto.balance');
    expect(keys).toContain('accounts/dto.ts:AddHoldingDto.quantity');
    expect(keys).toContain('accounts/dto.ts:PatchHoldingDto.feesTotal');
    expect(keys).toContain('transactions/dto.ts:CreateTransactionDto.amount');
    // And the second net: a number field no list of nouns would have reached.
    expect(keys).toContain('goals/dto.ts:CushionDto.monthsCovered');
    expect(keys).toContain('categories/categories.controller.ts:CreateRuleDto.priority');
    expect(keys.length).toBeGreaterThan(20);
  });

  it('demands a decimal string, or a written reason, on every field carrying an amount', () => {
    const unguarded = guardedFields()
      .filter((f) => !takesADecimalString(f.decorators))
      .filter((f) => !(f.key in NOT_MONEY_ON_THIS_SURFACE))
      .map((f) => f.key);
    expect(unguarded).toEqual([]);
  });

  it('accepts a JSON number nowhere', () => {
    // `@DecimalInput` was the decorator that quantized one on the way in. It is gone,
    // and its absence is asserted by name rather than by "the tests pass": a helper
    // reintroduced under that name would have to survive this line to land.
    expect(everyField().filter((f) => f.decorators.includes('@DecimalInput(')).length).toBe(0);

    // All ten are on the string path, like every other amount.
    const guarded = guardedFields()
      .filter((f) => takesADecimalString(f.decorators))
      .map((f) => f.key);
    for (const key of ONCE_TOLERATED_A_JSON_NUMBER) expect(guarded).toContain(key);
    expect(guarded).toContain('transactions/dto.ts:CreateTransactionDto.amount');
    // Not a creation-versus-repair split, in either direction: three of the ten repair
    // an account already created, and the route that creates an operation refuses a JSON
    // number too.
    expect(ONCE_TOLERATED_A_JSON_NUMBER.filter((k) => k.includes('PatchAccountDto.'))).toHaveLength(
      3,
    );
  });

  it('expires an exemption whose field is gone', () => {
    // An exemption that outlives its field is a reason nobody re-reads, pointing at
    // code nobody can find. The five moved here from `@IsNumber` prove the direction.
    const keys = new Set(guardedFields().map((f) => f.key));
    const stale = Object.keys(NOT_MONEY_ON_THIS_SURFACE).filter((key) => !keys.has(key));
    expect(stale).toEqual([]);
  });
});

/**
 * The other half of the same promise, for figures nobody typed.
 *
 * The decorators above refuse a body; this refuses a total. A net worth is a sum of
 * products of the columns a reader was allowed to fill, so it reaches widths no field of
 * it could, and the column it lands in answers a numeric overflow rather than a rounded
 * figure. The boundary is asserted to the cent because a ceiling one cent too high
 * refuses nothing at all: decimal.js rounds arithmetic to twenty significant digits, so
 * a ceiling worked out as `1e36 - 0.01` comes back 1e36.
 */
describe('a figure computed rather than typed', () => {
  it('holds the ceiling to the last cent the column takes', () => {
    expect(AMOUNT_CEILING.toFixed(2)).toBe(`${'9'.repeat(36)}.99`);
  });

  it('takes what fits and refuses the cent past it', () => {
    expect(fitsAmountColumn(AMOUNT_CEILING)).toBe(true);
    expect(fitsAmountColumn(AMOUNT_CEILING.negated())).toBe(true);
    expect(fitsAmountColumn(new Decimal(`1${'0'.repeat(36)}`))).toBe(false);
    expect(fitsAmountColumn(`-1${'0'.repeat(36)}`)).toBe(false);
  });

  it('refuses the product of a widest holding, which no field of it refused', () => {
    const quantity = new Decimal('9'.repeat(20));
    const price = new Decimal('9'.repeat(30));
    expect(fitsAmountColumn(quantity.times(price))).toBe(false);
  });

  it('rounds to the column before judging, so a third decimal cannot tip it over', () => {
    expect(fitsAmountColumn(`${'9'.repeat(36)}.994`)).toBe(true);
    expect(fitsAmountColumn(`${'9'.repeat(36)}.995`)).toBe(false);
  });
});
