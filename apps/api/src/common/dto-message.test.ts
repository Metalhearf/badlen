// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { readSource, sources } from './sources';

/**
 * The guard on the 240-odd schema refusals: every one is translated, since the web app
 * shows it verbatim in the form's banner, and none quotes a threshold it typed itself,
 * since a sentence saying eighty over a bound grown to 120 refuses the reader who obeys
 * it. `saysLimit` reads the figure off the decorator; this file makes it the only way.
 */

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
 * Decorators that carry their message by construction: `@DecimalString` (decimal-input.ts)
 * and the two password decorators composed in auth/dto.ts.
 */
const CARRIES_ITS_OWN = new Set(['DecimalString', 'IsChosenPassword', 'IsPasswordProof']);

interface Decorator {
  where: string;
  name: string;
  /** The call's arguments, parentheses balanced, comments and whitespace kept. */
  args: string;
}

/**
 * Every decorator call in the file, with its arguments, balanced by hand: arguments hold
 * parentheses of their own, which a lazy `\(([^)]*)\)` would cut in the middle.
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
 * The file with its comments blanked out, line for line: comments name decorators in
 * prose, and blanking keeps the reported line numbers.
 */
function withoutComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, (m) => m.replace(/[^\n]/g, ' '));
}

function everyDecorator(): Decorator[] {
  return sources().flatMap(({ file, text }) =>
    text.includes('class-validator') ? decorators(withoutComments(text), file) : [],
  );
}

const refusing = (): Decorator[] =>
  everyDecorator().filter(
    (d) => !SILENT.has(d.name) && (VALIDATING.test(d.name) || CARRIES_ITS_OWN.has(d.name)),
  );

const speaks = (d: Decorator): boolean =>
  CARRIES_ITS_OWN.has(d.name) || /\bsays(Limit|About)?\(/.test(d.args);

describe('The schema refusals', () => {
  it('really finds the decorators it claims to watch', () => {
    // A scanner that matched nothing would pass everything below. A floor, not a figure.
    const found = refusing();
    expect(found.length).toBeGreaterThan(200);
    expect(found.map((d) => d.name)).toContain('MaxLength');
    expect(found.map((d) => d.name)).toContain('DecimalString');
  });

  it('all speak through the message table', () => {
    const silent = refusing()
      .filter((d) => !speaks(d))
      .map((d) => `${d.where}  @${d.name}`);
    expect(silent).toEqual([]);
  });

  it('quote their threshold from the decorator, never from the sentence', () => {
    // `says` here would be a fixed sentence beside a moving number.
    const spelled = refusing()
      .filter((d) => HAS_A_THRESHOLD.test(d.name))
      .filter((d) => !/\bsaysLimit\(/.test(d.args))
      .map((d) => `${d.where}  @${d.name}`);
    expect(spelled).toEqual([]);
  });

  it('leave no hand-written figure inside a saysAbout', () => {
    // `saysAbout` must hand over the named constant the pattern was built from.
    const literals = everyDecorator()
      .flatMap((d) =>
        [...d.args.matchAll(/\bsaysAbout\(([^)]*)\)/g)].map((m) => [d, m[1]!] as const),
      )
      .filter(([, args]) => /['"`]?\d/.test(args.replace(/^[^,]*,/, '')))
      .map(([d]) => `${d.where}  saysAbout`);
    expect(literals).toEqual([]);
  });

  it('do not go back through a global exceptionFactory', () => {
    // A global factory cannot name the field in French, which a reader facing six boxes
    // needs first.
    const pipeline = readSource('common/request-pipeline.ts');
    expect(pipeline).toMatch(/new \w*ValidationPipe\(/);
    expect(pipeline).not.toContain('exceptionFactory');
  });
});
