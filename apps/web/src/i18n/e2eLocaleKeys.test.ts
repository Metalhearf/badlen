// @vitest-environment node
import { readdirSync, readFileSync } from 'node:fs';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

/**
 * Every locale key the e2e specs read exists. Nothing typechecks `e2e/`, and a renamed key
 * read there is `undefined`, which a locator takes as "any name": the spec then fails a
 * week later in CI, or not at all.
 */
const E2E = new URL('../../e2e/', import.meta.url);
const read = (file: string) => readFileSync(new URL(file, E2E), 'utf8');

const bundles = new Map<string, unknown>(
  [
    ...read('helpers.ts').matchAll(
      /export const (\w+Fr) = JSON\.parse\(\s*readFileSync\(new URL\('\.\.\/(src\/i18n\/locales\/fr\/\w+\.json)'/g,
    ),
  ].map(([, name, path]) => [
    name!,
    JSON.parse(readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8')),
  ]),
);

const at = (value: unknown, keys: string[]) =>
  keys.reduce<unknown>((v, k) => (v as Record<string, unknown> | undefined)?.[k], value);

describe('the e2e locale keys', () => {
  it('reads the bundles from helpers.ts', () => {
    expect([...bundles.keys()]).toContain('progressFr');
  });

  it('exist for every key the hand-written types of helpers.ts name', () => {
    const missing: string[] = [];
    const walk = (bundle: string, keys: string[], type: ts.TypeNode) => {
      if (!ts.isTypeLiteralNode(type)) {
        if (at(bundles.get(bundle), keys) === undefined)
          missing.push(`${bundle}.${keys.join('.')}`);
        return;
      }
      for (const member of type.members)
        if (ts.isPropertySignature(member) && member.type)
          walk(bundle, [...keys, member.name.getText(source)], member.type);
    };
    const source = ts.createSourceFile(
      'helpers.ts',
      read('helpers.ts'),
      ts.ScriptTarget.Latest,
      true,
    );
    source.forEachChild(function visit(node): void {
      if (
        ts.isVariableDeclaration(node) &&
        bundles.has(node.name.getText(source)) &&
        node.initializer &&
        ts.isAsExpression(node.initializer)
      )
        walk(node.name.getText(source), [], node.initializer.type);
      node.forEachChild(visit);
    });
    expect(missing).toEqual([]);
  });

  for (const file of readdirSync(E2E).filter((f) => f.endsWith('.ts'))) {
    it(`exist for every key ${file} reads`, () => {
      const source = read(file);
      const missing: string[] = [];
      // `progressFr.tiers` and `fromLocale(wealthFr.accounts.tab, 'settings')`.
      for (const [match, name, path, key] of source.matchAll(
        /(?:fromLocale\()?\b(\w+Fr)((?:\.\w+)*)(?:, '([^']+)'\))?/g,
      )) {
        if (!bundles.has(name!) || (!path && !key)) continue;
        const keys = [...path!.split('.').slice(1), ...(key ? [key] : [])];
        if (at(bundles.get(name!), keys) === undefined) missing.push(match);
      }
      expect(missing).toEqual([]);
    });
  }
});
