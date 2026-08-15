// @vitest-environment node
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * The guard on the 240-odd schema refusals: every one of them is translated, and none
 * of them quotes a threshold it typed itself.
 *
 * class-validator writes its own message in English, and a schema refusal is not a log
 * line: it is serialised into the response body and the web app puts it in the red
 * banner above the form, verbatim. So a decorator with no `message` option is an English
 * sentence in front of a French reader, and the compiler cannot see one.
 *
 * The second half is the part that matters more over time. The maintainer was offered a
 * central `exceptionFactory` reformulating by constraint type, which is a tenth of the
 * text and loses the field name, and chose to translate them one by one instead. The
 * cost he accepted is that a sentence and its constraint can come apart: a `@MaxLength`
 * whose column grows to 120 while its sentence still says eighty is worse than English,
 * because a reader who obeys it is still refused. `saysLimit` closes that by reading the
 * figure off the decorator, and this file makes using it the only way to land.
 */

const API_SRC = join(__dirname, '..');

/** Decorators that can refuse, and therefore need a sentence. */
const VALIDATING =
  /^(Is[A-Z]\w*|Matches|Length|MinLength|MaxLength|Min|Max|Array\w+|Contains|NotContains|Equals|NotEquals)$/;

/** Decorators that carry a threshold, or the set of accepted values. */
const HAS_A_THRESHOLD = /^(MinLength|MaxLength|Length|Min|Max|ArrayMinSize|ArrayMaxSize|IsIn)$/;

/** Structural decorators: they never refuse on their own, so they say nothing. */
const SILENT = new Set([
  'IsOptional',
  'ValidateIf',
  'ValidateNested',
  'Allow',
  'Type',
  'Transform',
]);

/**
 * `@DecimalString(SHAPE)` carries its message by construction (decimal-input.ts), which
 * is the whole reason the five amount shapes are one decorator rather than a `@Matches`
 * with an option beside it that somebody could forget.
 *
 * The two password decorators are the same bargain for the same reason. Composed in
 * auth/dto.ts out of `@MinLength`/`@MaxLength` and their `saysLimit` sentences, they are
 * what makes one password policy rather than seven copies of a pair of bounds, and the
 * rule below applies to the decorators inside them.
 */
const CARRIES_ITS_OWN = new Set(['DecimalString', 'IsChosenPassword', 'IsPasswordProof']);

interface Decorator {
  where: string;
  name: string;
  /** The call's arguments, parentheses balanced, comments and whitespace kept. */
  args: string;
}

function sources(dir: string, found: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name !== 'generated' && entry.name !== 'node_modules') sources(full, found);
    } else if (entry.name.endsWith('.ts') && !entry.name.endsWith('.test.ts')) {
      found.push(full);
    }
  }
  return found;
}

/**
 * Every decorator call in the file, with its arguments.
 *
 * Balanced by hand rather than by regex because the arguments hold parentheses of their
 * own: `@IsIn(TIME_WINDOWS as readonly string[], saysLimit('preferences.windowUnknown'))`
 * is one call, and a lazy `\(([^)]*)\)` would cut it in the middle and read the rest as
 * an untranslated decorator.
 */
function decorators(source: string, relative: string): Decorator[] {
  const out: Decorator[] = [];
  for (const match of source.matchAll(/@(\w+)\(/g)) {
    const name = match[1]!;
    let depth = 1;
    let i = match.index + match[0].length;
    for (; i < source.length && depth > 0; i += 1) {
      if (source[i] === '(') depth += 1;
      else if (source[i] === ')') depth -= 1;
    }
    out.push({
      where: `${relative}:${source.slice(0, match.index).split('\n').length}`,
      name,
      args: source.slice(match.index + match[0].length, i - 1),
    });
  }
  return out;
}

/**
 * The file with its comments blanked out, line for line.
 *
 * Every sentence in errors.ts and dto-message.ts explains itself by naming the decorator
 * it is about, so a scanner reading comments finds `@MaxLength` in prose and reports the
 * documentation as an untranslated decorator. Blanked rather than removed so the line
 * numbers it reports still point at the code.
 */
function withoutComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, (m) => m.replace(/[^\n]/g, ' '));
}

function everyDecorator(): Decorator[] {
  return sources(API_SRC).flatMap((file) => {
    const source = readFileSync(file, 'utf8');
    if (!source.includes('class-validator')) return [];
    return decorators(withoutComments(source), file.slice(API_SRC.length + 1));
  });
}

const refusing = (): Decorator[] =>
  everyDecorator().filter(
    (d) => !SILENT.has(d.name) && (VALIDATING.test(d.name) || CARRIES_ITS_OWN.has(d.name)),
  );

const speaks = (d: Decorator): boolean =>
  CARRIES_ITS_OWN.has(d.name) || /\bsays(Limit|About)?\(/.test(d.args);

describe('Les refus de schema', () => {
  it('trouve bien les decorateurs qu elle pretend surveiller', () => {
    // A scanner that silently matched nothing would pass every assertion below. The
    // count is a floor rather than a figure: it moves with every route added.
    const found = refusing();
    expect(found.length).toBeGreaterThan(200);
    expect(found.map((d) => d.name)).toContain('MaxLength');
    expect(found.map((d) => d.name)).toContain('DecimalString');
  });

  it('parlent tous par la table des messages', () => {
    const silent = refusing()
      .filter((d) => !speaks(d))
      .map((d) => `${d.where}  @${d.name}`);
    expect(silent).toEqual([]);
  });

  it('citent leur seuil depuis le decorateur, jamais depuis la phrase', () => {
    // The one rule that makes drift structural rather than a matter of care: a decorator
    // carrying a bound goes through `saysLimit`, which renders the message from
    // `ValidationArguments.constraints`. `says` there would be a fixed sentence beside a
    // moving number, which is the failure this whole file exists for.
    const spelled = refusing()
      .filter((d) => HAS_A_THRESHOLD.test(d.name))
      .filter((d) => !/\bsaysLimit\(/.test(d.args))
      .map((d) => `${d.where}  @${d.name}`);
    expect(spelled).toEqual([]);
  });

  it('ne laissent aucun chiffre ecrit a la main dans un saysAbout', () => {
    // `saysAbout` is the escape hatch for `@Matches`, whose constraint is a pattern and
    // not a bound, so the caller hands the figure over. What keeps its guarantee is that
    // it hands over the named constant the pattern was built from: a literal there is
    // exactly the second copy `saysLimit` exists to prevent.
    const literals = everyDecorator()
      .flatMap((d) =>
        [...d.args.matchAll(/\bsaysAbout\(([^)]*)\)/g)].map((m) => [d, m[1]!] as const),
      )
      .filter(([, args]) => /['"`]?\d/.test(args.replace(/^[^,]*,/, '')))
      .map(([d]) => `${d.where}  saysAbout`);
    expect(literals).toEqual([]);
  });

  it('ne repassent pas par un exceptionFactory global', () => {
    // The route the maintainer turned down, named so a later "this would be so much
    // shorter" has to argue with the decision rather than rediscover it. Reformulating
    // by constraint type in one place cannot name the field in French, and the field
    // name is what a reader with six boxes on screen needs first.
    const main = readFileSync(join(API_SRC, 'main.ts'), 'utf8');
    expect(main).toContain('new ValidationPipe(');
    expect(main).not.toContain('exceptionFactory');
  });
});
