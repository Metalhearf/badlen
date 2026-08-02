import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * The guard: no amount enters this application as a JSON number by accident.
 *
 * Money is stored as Decimal and never floats, and the one place that promise can be
 * broken without anybody noticing is a DTO: `@IsNumber() balance!: number` compiles,
 * validates, reads correctly and quietly hands Prisma a double. It happened on ten
 * fields across four DTOs, three of them on the account edit route, while the routes
 * that repair a line and the transaction routes beside them were taking decimal
 * strings, and nothing in the build could tell the two apart.
 *
 * So every field of every request body whose NAME says it carries money or a quantity
 * must accept the decimal-string form, through `@DecimalInput(...)` or through
 * `@Matches(SHAPE)`. Which of the two is a question of whether that field ever arrived
 * as a JSON number and not of what its route does (see decimal-input.ts), and the check
 * below does not care; a case of its own pins the ten that tolerate a number by name.
 * Anything else has to be declared below with the reason it is not money, which is a
 * sentence somebody has to write rather than a check somebody can forget.
 */

const DTO_DIR = join(import.meta.dirname, '..');

/** A property name that sounds like an amount, a quantity or a rate. */
const SOUNDS_LIKE_MONEY =
  /(amount|balance|price|cost|fee|tax|quantity|principal|salary|expense|rate|pct|^ter$)/i;

/**
 * The decorators that put a value on the decimal-string path. One shape per column
 * shape: `LOT_DECIMAL` is the Decimal(38,8) of a dated lot's quantity and unit price,
 * which keep ten decimals fewer than the held quantity `QUANTITY` guards.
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
 * The fields that still accept a JSON number, by name.
 *
 * They are the ten that were declared `@IsNumber` until the decimal string arrived, and
 * the list is here rather than described in prose because the sentence that described it
 * was wrong for months: it read as "creation routes tolerate a number, repair routes
 * refuse one", and three of these ten are on `PATCH /accounts/:id`, which repairs.
 */
const TOLERATES_A_JSON_NUMBER = [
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

const takesADecimalString = (decorators: string): boolean =>
  /@DecimalInput\(\s*(\w+)/.test(decorators)
    ? DECIMAL_SHAPES.includes(/@DecimalInput\(\s*(\w+)/.exec(decorators)![1]!)
    : DECIMAL_SHAPES.some((shape) => decorators.includes(`@Matches(${shape})`));

describe('La garde : aucun montant n entre en nombre', () => {
  it('trouve bien les champs qu elle pretend surveiller', () => {
    // A scanner that silently matched nothing would pass every assertion below.
    const keys = moneyFields().map((f) => f.key);
    expect(keys).toContain('accounts/dto.ts:AddBalanceDto.balance');
    expect(keys).toContain('accounts/dto.ts:AddHoldingDto.quantity');
    expect(keys).toContain('accounts/dto.ts:PatchHoldingDto.feesTotal');
    expect(keys).toContain('transactions/dto.ts:CreateTransactionDto.amount');
    expect(keys.length).toBeGreaterThan(20);
  });

  it('exige une chaine decimale, ou une raison ecrite, sur chaque champ qui porte un montant', () => {
    const unguarded = moneyFields()
      .filter((f) => !takesADecimalString(f.decorators))
      .filter((f) => !(f.key in NOT_MONEY_ON_THIS_SURFACE))
      .map((f) => f.key);
    expect(unguarded).toEqual([]);
  });

  it('n accepte un nombre JSON que sur les dix champs qui en acceptaient deja un', () => {
    const tolerant = everyField()
      .filter((f) => f.decorators.includes('@DecimalInput('))
      .map((f) => f.key)
      .sort();
    expect(tolerant).toEqual(TOLERATES_A_JSON_NUMBER);
    // Not a creation-versus-repair split, in either direction: three of the ten repair
    // an account already created, and the route that creates an operation refuses one.
    expect(tolerant.filter((key) => key.includes('PatchAccountDto.'))).toHaveLength(3);
    const strings = moneyFields()
      .filter((f) => !f.decorators.includes('@DecimalInput('))
      .map((f) => f.key);
    expect(strings).toContain('transactions/dto.ts:CreateTransactionDto.amount');
  });

  it('fait expirer une exemption dont le champ a disparu', () => {
    // An exemption that outlives its field is a reason nobody re-reads, pointing at
    // code nobody can find. The five moved here from `@IsNumber` prove the direction.
    const keys = new Set(moneyFields().map((f) => f.key));
    const stale = Object.keys(NOT_MONEY_ON_THIS_SURFACE).filter((key) => !keys.has(key));
    expect(stale).toEqual([]);
  });
});
