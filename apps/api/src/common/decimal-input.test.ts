import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { Decimal } from 'decimal.js';
import { AMOUNT_CEILING, fitsAmountColumn } from './decimal-input';

/**
 * The guard: no amount enters this application as a JSON number.
 *
 * Money is stored as Decimal and never floats, and the one place that promise can be
 * broken without anybody noticing is a DTO: `@IsNumber() balance!: number` compiles,
 * validates, reads correctly and quietly hands Prisma a double. Nothing in the build can
 * tell such a field apart from the one declared beside it that takes a decimal string.
 *
 * So every field of every request body whose NAME says it carries money or a quantity
 * carries `@DecimalString(SHAPE)`, which takes the string form and nothing else.
 * Anything else has to be declared below with the reason it is not money, which is a
 * sentence somebody has to write rather than a check somebody can forget.
 */

const DTO_DIR = join(import.meta.dirname, '..');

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

/** Every DTO file under apps/api/src, whatever its depth. */
function dtoFiles(dir: string, found: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name !== 'generated' && entry.name !== 'node_modules') dtoFiles(full, found);
    } else if (entry.name === 'dto.ts' || entry.name.endsWith('.dto.ts')) {
      found.push(full);
    }
  }
  return found;
}

/**
 * The declared fields of a file, each with the decorators that precede it.
 *
 * A property declaration ends at a `;`, and everything since the previous `;` or `{`
 * is what decorates it, which is true of both styles the codebase uses (one decorator
 * per line and several on the declaration's own line).
 */
function fields(source: string, relative: string): Field[] {
  const clean = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
  const out: Field[] = [];
  for (const [, name, body] of clean.matchAll(/export class (\w+)\s*\{([\s\S]*?)\n\}/g)) {
    for (const raw of body!.split(';')) {
      const chunk = raw.trim();
      const declaration = /(?:^|\)\s*|\n\s*)([A-Za-z_]\w*)[?!]?\s*:\s*([^;]+)$/.exec(chunk);
      if (!declaration) continue;
      out.push({
        key: `${relative}:${name}.${declaration[1]}`,
        type: declaration[2]!.trim(),
        // The match starts one character before the name, so the decorator it belongs
        // to keeps the closing parenthesis that says which shape it asked for.
        decorators: chunk.slice(0, declaration.index + 1).replace(/\s+/g, ' '),
      });
    }
  }
  return out;
}

/**
 * The fields to hold to the rule: named like an amount, and not a flag. `amountsHidden`
 * is the reason for the second half, and a boolean is the one type that can never be
 * carrying a value; excluding it by type rather than by name means the next preference
 * called `amountsRounded` does not need an exemption either.
 */
function moneyFields(): Field[] {
  return everyField().filter(
    (f) => SOUNDS_LIKE_MONEY.test(f.key.split('.').pop()!) && !/^boolean/.test(f.type),
  );
}

/** Every declared field of every DTO, money-sounding or not. */
function everyField(): Field[] {
  return dtoFiles(DTO_DIR).flatMap((file) =>
    fields(readFileSync(file, 'utf8'), file.slice(DTO_DIR.length + 1)),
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
    const keys = moneyFields().map((f) => f.key);
    expect(keys).toContain('accounts/dto.ts:AddBalanceDto.balance');
    expect(keys).toContain('accounts/dto.ts:AddHoldingDto.quantity');
    expect(keys).toContain('accounts/dto.ts:PatchHoldingDto.feesTotal');
    expect(keys).toContain('transactions/dto.ts:CreateTransactionDto.amount');
    expect(keys.length).toBeGreaterThan(20);
  });

  it('demands a decimal string, or a written reason, on every field carrying an amount', () => {
    const unguarded = moneyFields()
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
    const guarded = moneyFields()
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
    const keys = new Set(moneyFields().map((f) => f.key));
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
