import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';

/**
 * Every route this API declares, read off the controller sources rather than off a list
 * somebody maintains.
 *
 * Two guards rest on it, and both are about the route that gets added tomorrow: the
 * isolation suite fails when a route carrying an identifier has no proof that it refuses
 * another reader's row, and the repairability inventory fails when a line a reader can
 * create has no stated answer on whether it can be corrected or deleted. Reading the
 * sources is what makes either one impossible to forget: a decorator is enough to be
 * seen, no registration step is involved.
 *
 * Read off the syntax tree and not with a regular expression, which the quality review
 * walked past twice. `@Get(":id/leak")` with double quotes was invisible to a pattern
 * written for single ones, so a route with an identifier joined the API and the isolation
 * suite stayed green; and `// @Get(':id/ghost')` written in a comment invented a route
 * that does not exist, so an ordinary sentence about a route made the same suite red. A
 * decorator is a node, a comment is not, and a quote is not part of a string's value.
 *
 * Returned as `VERB /path`, the path being the controller prefix joined with the method
 * path, so `@Controller('accounts')` plus `@Patch(':id/holdings/:holdingId')` reads
 * `PATCH /accounts/:id/holdings/:holdingId`.
 */
export function collectRoutes(): string[] {
  const root = join(__dirname, '..');
  const files: string[] = [];
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name !== 'generated' && entry.name !== 'node_modules') walk(full);
      } else if (entry.name.endsWith('.controller.ts')) {
        files.push(full);
      }
    }
  };
  walk(root);

  const routes: string[] = [];
  for (const file of files.sort()) {
    const source = ts.createSourceFile(
      file,
      readFileSync(file, 'utf8'),
      ts.ScriptTarget.Latest,
      true,
    );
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

/**
 * The path the decorator was given, as a value. A decorator called with no argument
 * declares the prefix itself (`@Get()`), which is an empty path and not a missing one.
 */
function decoratorArgument(node: ts.Node, names: readonly string[]): string | undefined {
  const call = decoratorOf(node, names);
  if (!call) return undefined;
  const first = call.arguments[0];
  if (!first) return '';
  return ts.isStringLiteralLike(first) ? first.text : undefined;
}
