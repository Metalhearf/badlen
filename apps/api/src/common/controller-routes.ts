import ts from 'typescript';
import { sources } from './sources';

/**
 * Every route this API declares, as `VERB /prefix/path`, read off the controllers' syntax
 * trees so the guards built on it (isolation, repairability) see tomorrow's route with no
 * registration step. A syntax tree, not a pattern: it ignores comments and either quote.
 */
export function collectRoutes(): string[] {
  const controllers = sources((file) => file.endsWith('.controller.ts')).sort((a, b) =>
    a.file.localeCompare(b.file),
  );

  const routes: string[] = [];
  for (const { file, text } of controllers) {
    const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
    for (const statement of source.statements) {
      if (!ts.isClassDeclaration(statement)) continue;
      const base = decoratorArgument(statement, ['Controller']) ?? '';
      for (const member of statement.members) {
        if (!ts.isMethodDeclaration(member)) continue;
        const verb = decoratorName(member, VERBS);
        if (!verb) continue;
        const path = [base, decoratorArgument(member, VERBS) ?? ''].filter(Boolean).join('/');
        routes.push(`${verb.toUpperCase()} /${path}`);
      }
    }
  }
  return routes;
}

const VERBS = ['Get', 'Post', 'Put', 'Patch', 'Delete'];

/** The decorator of `node` whose name is one of `names`, or undefined. */
function decoratorOf(node: ts.Node, names: readonly string[]): ts.CallExpression | undefined {
  for (const decorator of ts.getDecorators(node as ts.HasDecorators) ?? []) {
    const call = decorator.expression;
    if (!ts.isCallExpression(call) || !ts.isIdentifier(call.expression)) continue;
    if (names.includes(call.expression.text)) return call;
  }
  return undefined;
}

function decoratorName(node: ts.Node, names: readonly string[]): string | undefined {
  const call = decoratorOf(node, names);
  return call && ts.isIdentifier(call.expression) ? call.expression.text : undefined;
}

/** The path the decorator was given; no argument is an empty path, not a missing one. */
function decoratorArgument(node: ts.Node, names: readonly string[]): string | undefined {
  const call = decoratorOf(node, names);
  if (!call) return undefined;
  const first = call.arguments[0];
  if (!first) return '';
  return ts.isStringLiteralLike(first) ? first.text : undefined;
}
