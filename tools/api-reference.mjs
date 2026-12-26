#!/usr/bin/env node
/**
 * Writes the documentation site's page for the surface a scoped API key exposes.
 *
 * The reference is generated from the TypeScript program of `apps/api`, never typed by
 * hand, because a hand-written one rots the day a route moves and rots silently: a path
 * inside prose is a string no compiler reads. What is read here is what the compiler
 * reads, the decorator nodes of `PublicApiController` for the verb, the path and the
 * `@Scopes` a key must carry, the DTO classes for the body, and the checker's own return
 * type for the answer. Nothing in between is maintained in parallel, so there is nothing
 * to forget to update.
 *
 * `--check` regenerates it in memory and compares. `public-api-reference.test.ts` runs
 * that mode inside the API suite, so a route added, moved, re-scoped or re-shaped without
 * `pnpm api:reference` fails the gate rather than shipping a reference that lies.
 *
 * Why the AST and not the running app: the metadata Nest dispatches on only exists once
 * the module is instantiated, which needs a database and a built dist. The decorators
 * are the same declarations, available with nothing running. The one thing an AST reader
 * can do that the framework cannot is miss something, so the test reads the *runtime*
 * metadata of the same class (`Reflect.getMetadata`) and holds this file's output against
 * it: two independent readings of one truth, agreeing.
 *
 * Deliberately a page of the documentation site and not a route the app serves. A
 * reference route would be a second surface to authenticate, and the app has no business
 * shipping a convenience endpoint nobody asked for. The site, on the other hand, is where
 * a reader lands: the page next to this one says how to issue a key, and until this file
 * wrote into `src/content/docs/`, what that key opened was only readable in the
 * repository.
 *
 * Which is why the Starlight frontmatter below is written here rather than kept by hand at
 * the top of the generated file: a header typed into the page would be gone at the first
 * regeneration, and the build would then refuse a page with no title.
 */
import ts from 'typescript';
import prettier from 'prettier';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = join(dirname(fileURLToPath(import.meta.url)), '..');
const API = join(REPO, 'apps', 'api');
const CONTROLLER = join(API, 'src', 'api-keys', 'public-api.controller.ts');
const PIPELINE = join(API, 'src', 'common', 'request-pipeline.ts');
const SITE = join(REPO, 'docs', 'src', 'content', 'docs');
/**
 * The French half of the site puts one of these before a colon, as `docs/TRANSLATION.md`
 * requires. Spelled as an escape and not as the character itself: a no-break space inside
 * a source file is what `no-irregular-whitespace` exists to refuse, and nothing in the
 * editor tells it apart from an ordinary one.
 */
const NBSP = '\u00a0';
/**
 * The page, in each language the site is written in.
 *
 * Two files and not one, carrying the same English body. The site is bilingual and this
 * body is not translatable: it is the controller's own paths, scopes and field names, and
 * a hand-translated copy would be overwritten by the next run anyway.
 *
 * Leaving the French side to Starlight was the other way, and it was measured before it
 * was refused. With the page present in the default locale only, `/fr/...` is still
 * built and still answers: it serves the English page whole, with the English title in
 * the French sidebar and the English heading on the page, under `<html lang="fr">`, and
 * says nothing at all about why -- no banner, no note, not a word. (Starlight 0.42: the
 * notice its documentation describes for untranslated content is not rendered here.) So a
 * French reader meets an English page with no explanation, announced in the column by a
 * label in a language the rest of the column is not in, and read aloud in French by a
 * screen reader because the document claims to be French.
 *
 * The French page is therefore generated too: it carries a title, a description, a
 * sidebar label and one note of its own saying why the rest is in English. Everything
 * under that note is the same generated matter as the English page, so there is nothing
 * to keep up to date -- one run writes both, and the two files are always touched by the
 * same commit, which is also what keeps `tools/translation-status.mjs` quiet.
 *
 * `prose` is what each of them says before the generated matter starts. Everything below
 * it comes from the code and is the same in both.
 */
const PAGES = [
  {
    out: join(SITE, 'automation', 'api-reference.md'),
    label: 'REST API',
    title: 'REST API reference',
    description:
      'Every route a scoped API key reaches, each with the scope it requires, the body it accepts and the answer it sends back.',
    prose: (prefix, count) =>
      `The \`/${prefix}/v1\` surface: the ${count} routes an API key reaches, and nothing else. The
application's own routes are not here, because a key does not open them. Generated from
\`apps/api/src/api-keys/public-api.controller.ts\`: its decorators for the verb, the path and
the scope, its DTO classes for the body, the compiler's own return type for the answer.
[API keys](/automation/api-keys/) explains how a key is issued.

A scope opens a route, and it also shapes the answer. A field reserved to another scope is
served only to a key carrying that scope, which is why the shapes below mark such fields
optional: the account an operation or a held line sits in is named by \`accounts:read\`, and
an insights card is served only to a key carrying the scope of the figure it rests on
(\`dashboard:read\` for the net worth, its change over the year and the allocation,
\`accounts:read\` for the unrealised gain, \`transactions:read\` for the biggest expenses and
the main categories). The writes follow the same rule: the reconcile dry run compares a batch
with the stored operations (\`new\`, \`duplicates\`, \`deleted\`, \`flagged\`, \`relabeled\`,
\`fuzzy\` and the questions) only for a key carrying \`transactions:read\`, and otherwise
answers the totals of the batch it was sent; a purchase without an entry day is refused with
the held lines quoted only to a key carrying \`positions:read\`, and a key without it is asked
for the day on every call; a wallet created with an address needs \`accounts:read\`, and a
balance is answered with what was sent, not the stored row, to a key without it.
Two things are deliberate: \`analytics:read\`
answers the value series and the drift the settings screen names under it, which is the net
worth over time, and \`GET /api/v1/accounts\` answers what each account is worth without its
\`iban\`, its \`bic\` or a property's address, which that scope names nowhere.`,
    note: '',
  },
  {
    out: join(SITE, 'fr', 'automation', 'api-reference.md'),
    label: 'API REST',
    title: "Référence de l'API REST",
    description:
      "Toutes les routes accessibles avec une clé d'API, avec pour chacune la portée requise, le corps accepté et la réponse renvoyée.",
    prose: (prefix, count) =>
      `La surface \`/${prefix}/v1\`${NBSP}: les ${count} routes accessibles avec une clé d'API, et rien
d'autre. Les routes internes de l'application n'y figurent pas, puisqu'une clé n'y donne pas
accès. La page est générée à partir de \`apps/api/src/api-keys/public-api.controller.ts\`${NBSP}:
ses décorateurs donnent le verbe, le chemin et la portée, ses classes DTO le corps de la
requête, et le type de retour calculé par le compilateur la réponse. La page [Clés
API](/fr/automation/api-keys/) explique comment créer une clé.

Une portée donne accès à une route, mais elle détermine aussi le contenu de la réponse. Un
champ réservé à une autre portée n'est renvoyé qu'aux clés qui la possèdent, c'est pourquoi
les formats ci-dessous le marquent comme facultatif. Ainsi, le compte d'une opération ou
d'une ligne détenue relève de \`accounts:read\`, et une carte de réalisations n'est renvoyée
qu'à une clé qui possède la portée du chiffre dont elle dépend (\`dashboard:read\` pour le
patrimoine net, son évolution sur un an et la répartition, \`accounts:read\` pour la
plus-value latente, \`transactions:read\` pour les plus grosses dépenses et les principales
catégories). Les écritures suivent la même règle${NBSP}: la simulation de rapprochement ne
compare un lot aux opérations enregistrées (\`new\`, \`duplicates\`, \`deleted\`, \`flagged\`,
\`relabeled\`, \`fuzzy\` et les questions) que pour une clé qui possède \`transactions:read\`, et
renvoie sinon les totaux du lot envoyé${NBSP}; un achat refusé faute de jour d'entrée ne cite les
lignes détenues qu'à une clé qui possède \`positions:read\`, et une clé qui ne l'a pas doit
envoyer le jour à chaque appel. Créer un portefeuille avec une adresse demande
\`accounts:read\`, et un solde est renvoyé tel qu'envoyé, non tel qu'enregistré, à une clé qui
ne l'a pas.
Deux choix sont délibérés${NBSP}: \`analytics:read\` renvoie les séries de valeur et
la dérive que l'écran des réglages mentionne sous cette portée, c'est-à-dire le patrimoine
net dans le temps, et \`GET /api/v1/accounts\` renvoie la valeur de chaque compte sans son
\`iban\`, son \`bic\` ni l'adresse d'un bien, que cette portée ne mentionne nulle part.`,
    // The one sentence on this page that is addressed to a French reader rather than
    // describing the API. It is here and not on the English page because it answers a
    // question only a French reader asks.
    note: `:::note
Cette page est en anglais${NBSP}: elle est générée à partir du code, où les chemins, les portées
et les noms de champs sont en anglais. Une version traduite ne correspondrait à rien de ce
que le serveur accepte.
:::`,
  },
];
const CLASS = 'PublicApiController';

const VERBS = ['Get', 'Post', 'Put', 'Patch', 'Delete'];
/**
 * The whole of what a handler here is allowed to wear. Kept as short as the controller
 * really is rather than as long as Nest allows: `@HttpCode`, a method-level `@UseGuards`
 * or a `@Header` each change what the reference ought to say, so meeting one has to stop
 * the run instead of being waved through unprinted.
 */
const KNOWN_METHOD_DECORATORS = [...VERBS, 'Scopes'];

function fail(message) {
  console.error(`api-reference: ${message}`);
  process.exit(2);
}

/**
 * The prefix `request-pipeline.ts` puts in front of every path.
 *
 * The one thing here read out of the text rather than off the syntax tree, because
 * pulling that file into the program costs the whole application graph for one string. The
 * count is what makes it safe: a second mention anywhere in that file, comment included,
 * stops the run rather than picking one.
 */
function globalPrefix() {
  const source = readFileSync(PIPELINE, 'utf8');
  const found = [...source.matchAll(/setGlobalPrefix\(\s*'([^']*)'\s*\)/g)];
  if (found.length !== 1)
    fail(`expected one setGlobalPrefix in request-pipeline.ts, found ${found.length}`);
  return found[0][1];
}

/**
 * The program every shape below is read out of.
 *
 * Module-level, and the only state here that is. What needs it is `unresolved`, which
 * runs at the bottom of a recursion six frames deep, and carrying a program through
 * `wire`, `union` and `propertyShape` would put a parameter in every signature for the
 * sake of the one place that ever reads it.
 */
let program;

function build() {
  const config = ts.readConfigFile(join(API, 'tsconfig.json'), ts.sys.readFile);
  if (config.error) fail('cannot read apps/api/tsconfig.json');
  const parsed = ts.parseJsonConfigFileContent(config.config, ts.sys, API);
  program = ts.createProgram([CONTROLLER], parsed.options);
  const source = program.getSourceFile(CONTROLLER);
  if (!source) fail(`cannot load ${CONTROLLER}`);
  return { checker: program.getTypeChecker(), source };
}

/**
 * Stops the run on the type the checker hands back where it resolved none.
 *
 * It arrives as `any`, so without this the branch below prints it as `unknown` and the
 * run finishes successfully on a reference that states a shape no caller can send. What
 * `--check` then reports is that the page "no longer matches the code", under an
 * instruction to run `pnpm api:reference` -- and following that instruction writes the
 * hole into the file and makes the gate green over it. One unresolved name is enough:
 * `savingsProduct?: "livret_a" | ... | "autre"` became `savingsProduct?: unknown`, and
 * the field read as its author's mistake while the compiler was the one with something
 * to say.
 *
 * So the compiler is asked, and says it. The diagnostics are fetched here rather than
 * after `createProgram` because on the ordinary run there is nothing to fetch: checking
 * the whole program costs about as much as building it, and the error type is both the
 * exact signal and a free one.
 *
 * The commonest thing it has to say here is that a name is missing from `@badlen/shared`.
 * apps/api reads that package through its built `.d.ts`, so a `packages/shared/dist`
 * older than `packages/shared/src` -- one rebase, one branch switch -- hides from the
 * checker every export written since. `pnpm --filter @badlen/shared build` is the answer
 * to that one, and the sentences below are what distinguish it from a real defect.
 */
function unresolved(type, checker) {
  const said = program.getSemanticDiagnostics().map((d) => {
    const message = ts.flattenDiagnosticMessageText(d.messageText, ' ');
    if (!d.file || d.start === undefined) return `  ${message}`;
    const { line } = d.file.getLineAndCharacterOfPosition(d.start);
    return `  ${d.file.fileName.replace(`${REPO}/`, '')}:${line + 1} ${message}`;
  });
  fail(
    [
      `the checker resolved no type for ${checker.typeToString(type)}, so the reference`,
      'it would write is not the one the code describes. The compiler says:',
      ...(said.length > 0 ? said : ['  (nothing, which is itself worth a look)']),
      'If a name above is missing from @badlen/shared, its build is behind its source:',
      'run `pnpm --filter @badlen/shared build`.',
    ].join('\n'),
  );
}

/** `Scopes('a', 'b')` -> `{ name: 'Scopes', args: ["'a'", "'b'"] }`, as written. */
function decorators(node) {
  return (ts.getDecorators(node) ?? []).map((d) => {
    const expression = d.expression;
    if (ts.isCallExpression(expression)) {
      return {
        name: expression.expression.getText(),
        args: expression.arguments.map((a) => a.getText()),
      };
    }
    return { name: expression.getText(), args: [] };
  });
}

const stringLiteral = (text) => text.replace(/^'(.*)'$/s, '$1');

// --- the shape a payload takes on the wire ---------------------------------------

const INDENT = '  ';

/**
 * A type as JSON sees it, which is not always as TypeScript writes it: a decimal (a
 * column's `BigNumber`, or a `Decimal` the API computed) and a `Date` all leave here as
 * strings, because that is what `JSON.stringify` makes of them and a caller parsing the
 * response has no BigNumber, Decimal or Date to receive.
 */
function wire(type, checker, depth, seen) {
  const alias = type.aliasSymbol?.getName();
  if (alias === 'JsonValue' || alias === 'InputJsonValue') return 'json';

  const name = type.getSymbol()?.getName();
  if (name === 'Decimal' || name === 'BigNumber') return 'string (decimal)';
  if (name === 'Date') return 'string (ISO 8601)';

  const f = ts.TypeFlags;
  // Before `any` is printed, which of the two it is. `error` is the intrinsic name the
  // checker gives the `any` it falls back to where it failed to resolve a type, and it
  // is the only way to tell that apart from an `any` somebody wrote: both carry the Any
  // flag and both print as `any`. See `unresolved`.
  if (type.intrinsicName === 'error') unresolved(type, checker);
  if (type.flags & (f.Any | f.Unknown)) return 'unknown';
  if (type.flags & f.Void) return 'nothing';
  if (type.flags & (f.String | f.Number | f.Boolean | f.Null | f.Undefined | f.Never)) {
    return checker.typeToString(type);
  }
  if (type.isLiteral() || type.flags & f.BooleanLiteral) return checker.typeToString(type);

  if (checker.isArrayType(type)) {
    const element = checker.getTypeArguments(type)[0];
    return `${wire(element, checker, depth, seen)}[]`;
  }

  if (type.isUnion()) {
    return union(type.types, checker, depth, seen);
  }

  // A map keyed by strings (`Record<string, string>`) carries no named property; the
  // reference says what its values are rather than printing the TypeScript helper.
  const index = checker.getIndexInfoOfType(type, ts.IndexKind.String);
  if (index) return `{ [key: string]: ${wire(index.type, checker, depth, seen)} }`;

  const properties = checker.getPropertiesOfType(type);
  if (properties.length === 0) return checker.typeToString(type);
  if (depth >= 6 || seen.has(type)) return checker.typeToString(type);

  const nested = new Set(seen);
  nested.add(type);
  const pad = INDENT.repeat(depth + 1);
  const lines = properties.map((property) => {
    // `getTypeOfSymbol` and not `getTypeOfSymbolAtLocation`: a property of a mapped type
    // (`Partial<Record<Cat, number>>`) has no declaration to stand at, and the located
    // form answers `unknown` for it rather than saying so.
    const declared = checker.getTypeOfSymbol(property);
    const optional = (property.flags & ts.SymbolFlags.Optional) !== 0;
    const shown = propertyShape(declared, optional, checker, depth + 1, nested);
    return `${pad}${property.getName()}${optional ? '?' : ''}: ${shown}`;
  });
  return ['{', ...lines, `${INDENT.repeat(depth)}}`].join('\n');
}

/**
 * The members of a union, rendered and joined, with `null` moved to the end: a reader
 * scans the shape for the type first and for its absence second.
 */
function union(members, checker, depth, seen) {
  const parts = [];
  for (const member of members) {
    const rendered = wire(member, checker, depth, seen);
    if (!parts.includes(rendered)) parts.push(rendered);
  }
  // `true | false` is how the checker decomposes a boolean; put it back.
  if (parts.includes('true') && parts.includes('false')) {
    const rest = parts.filter((p) => p !== 'true' && p !== 'false');
    parts.splice(0, parts.length, 'boolean', ...rest);
  }
  const empty = (p) => p === 'null' || p === 'undefined';
  return [...parts.filter((p) => !empty(p)), ...parts.filter(empty)].join(' | ');
}

/**
 * A property's type as the shape prints it. `undefined` is dropped from an optional
 * one, where the `?` has already said it, and kept nowhere else.
 */
function propertyShape(type, optional, checker, depth, seen) {
  if (!optional || !type.isUnion()) return wire(type, checker, depth, seen);
  const kept = type.types.filter((t) => (t.flags & ts.TypeFlags.Undefined) === 0);
  if (kept.length === 0) return 'undefined';
  return kept.length === 1
    ? wire(kept[0], checker, depth, seen)
    : union(kept, checker, depth, seen);
}

/** The type a handler answers with, its promise unwrapped. */
function responseShape(method, checker) {
  const signature = checker.getSignatureFromDeclaration(method);
  if (!signature) return 'unknown';
  const returned = checker.getReturnTypeOfSignature(signature);
  const awaited = checker.getAwaitedType?.(returned) ?? returned;
  return wire(awaited ?? returned, checker, 0, new Set());
}

// --- the body a route accepts ------------------------------------------------------

/** A message argument says nothing about the shape; it is dropped from the summary. */
function meaningful(text) {
  if (/^(says|saysLimit|msg|msgWith)\(/.test(text)) return undefined;
  if (text === '{}' || text === '{ each: true }') return undefined;
  if (/=>/.test(text)) return '…';
  return text.length > 48 ? '…' : text;
}

/** The validators a DTO property wears, as the decorators are written next to it. */
function validators(property) {
  return decorators(property)
    .map(({ name, args }) => {
      const kept = args.map(meaningful).filter((a) => a !== undefined);
      return kept.length > 0 ? `${name}(${kept.join(', ')})` : name;
    })
    .join(', ');
}

/**
 * The `z.object({...})` a name is declared with, found in the sources rather than through
 * the checker: apps/api reads @badlen/shared through its built `.d.ts`, where the schema
 * is a type and its checks, the regexes, the lengths, the defaults, are gone. So the
 * name comes from the declaration the compiler resolved, and the literal comes from the
 * one file that declares it. Two files declaring it would make the answer a guess, so
 * that stops the run.
 */
function zodObjectNamed(name) {
  const found = [];
  for (const file of sourcesMentioning(name)) {
    const text = readFileSync(file, 'utf8');
    const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
    const visit = (node) => {
      if (
        ts.isVariableDeclaration(node) &&
        ts.isIdentifier(node.name) &&
        node.name.text === name &&
        node.initializer
      ) {
        found.push(node.initializer);
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
  }
  if (found.length === 0) return undefined;
  if (found.length > 1) fail(`${name} is declared in ${found.length} places; which one is it?`);

  let literal;
  const findObject = (node) => {
    if (!literal && ts.isObjectLiteralExpression(node)) literal = node;
    else if (!literal) ts.forEachChild(node, findObject);
  };
  findObject(found[0]);
  return literal;
}

/** The workspace sources whose text carries `name` at all, so the rest are not parsed. */
function sourcesMentioning(name) {
  const roots = [join(API, 'src'), join(REPO, 'packages', 'shared', 'src')];
  const out = [];
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name !== 'generated' && entry.name !== 'node_modules') walk(full);
      } else if (entry.name.endsWith('.ts') && !entry.name.endsWith('.test.ts')) {
        if (readFileSync(full, 'utf8').includes(name)) out.push(full);
      }
    }
  };
  for (const root of roots) walk(root);
  return out;
}

/**
 * The zod object a body field's element type was inferred from, when it was: the two
 * import routes take their lines as `CanonicalTransactionInput[]`, and every check those
 * lines are really held to lives in that schema rather than in a decorator here.
 *
 * Followed through the declarations, `z.input<typeof canonicalTransactionSchema>` to the
 * `z.object({...})` it names, so the reference prints the checks as the schema writes
 * them. Returns nothing when the field is not shaped that way, and that absence is itself
 * visible: it changes the generated file, which `--check` refuses.
 */
function zodSchemaOf(typeNode, checker) {
  if (!typeNode) return undefined;
  const element = ts.isArrayTypeNode(typeNode) ? typeNode.elementType : typeNode;
  if (!ts.isTypeReferenceNode(element)) return undefined;

  // An imported name resolves to its import specifier first; the declaration wanted is
  // what that specifier points at.
  let symbol = checker.getSymbolAtLocation(element.typeName);
  if (symbol && symbol.flags & ts.SymbolFlags.Alias) symbol = checker.getAliasedSymbol(symbol);
  const alias = symbol?.declarations?.[0];
  if (!alias || !ts.isTypeAliasDeclaration(alias)) return undefined;

  // The `typeof someSchema` inside `z.input<typeof someSchema>`.
  let query;
  const findQuery = (node) => {
    if (!query && ts.isTypeQueryNode(node)) query = node;
    else if (!query) ts.forEachChild(node, findQuery);
  };
  findQuery(alias.type);
  if (!query || !ts.isIdentifier(query.exprName)) return undefined;

  const literal = zodObjectNamed(query.exprName.text);
  if (!literal) return undefined;

  const patterns = regexConstantsIn(literal.getSourceFile());
  const fields = literal.properties.filter(ts.isPropertyAssignment).map((property) => ({
    name: property.name.getText(),
    // A chain broken over several lines by the formatter reads as one call again.
    checks: readable(
      property.initializer.getText().replace(/\s+/g, ' ').replace(/ \./g, '.'),
      patterns,
    ),
  }));
  if (fields.length === 0) return undefined;
  return { name: query.exprName.text, fields };
}

/** Every `const NAME = /…/;` of a file, by name: the patterns a check is written with. */
function regexConstantsIn(source) {
  const out = new Map();
  for (const statement of source.statements) {
    if (!ts.isVariableStatement(statement)) continue;
    for (const declaration of statement.declarationList.declarations) {
      const { name, initializer } = declaration;
      if (ts.isIdentifier(name) && initializer && ts.isRegularExpressionLiteral(initializer)) {
        out.set(name.text, initializer.getText());
      }
    }
  }
  return out;
}

/**
 * The rule a check states, rather than the line that states it.
 *
 * The schema names its patterns and attaches a key to every refusal, so a caller outside
 * this repository was being shown `regex(ISO_DAY_SHAPE, 'date.format')` — two identifiers
 * that mean nothing to them, in the one table meant to tell them what the route accepts.
 * The pattern is substituted for its name and the key dropped, which puts the cell back to
 * what a reader can check a body against.
 */
function readable(checks, patterns) {
  // On word boundaries, or `DECIMAL_STRING` would be substituted inside
  // `POSITIVE_DECIMAL_STRING` and leave half a name glued to a pattern.
  let out = checks;
  for (const [name, pattern] of patterns) {
    out = out.replace(new RegExp(`\\b${name}\\b`, 'g'), pattern);
  }
  // The message key, in the two forms the schema attaches one: a trailing string argument,
  // and zod's `{ error: () => '...' }` for an enum.
  return out.replace(/, \{ error: \(\) => '[\w.]+' \}/g, '').replace(/, '[\w]+\.[\w]+'\)/g, ')');
}

/** The class a `@Body()` parameter is typed with, walked property by property. */
function bodyFields(parameter, checker) {
  const type = checker.getTypeAtLocation(parameter);
  const declaration = type.getSymbol()?.declarations?.[0];
  if (!declaration || !ts.isClassDeclaration(declaration)) {
    fail(`@Body() on ${parameter.getText()} is not typed with a DTO class`);
  }
  // A property wearing no validator at all is not part of the body: `whitelist` strips
  // what no decorator claims, and `forbidNonWhitelisted` then refuses it by name. Printing
  // it would advertise a field that answers 400.
  const fields = declaration.members
    .filter(ts.isPropertyDeclaration)
    .filter((property) => validators(property) !== '');
  return fields.map((property) => {
    const declared = checker.getTypeAtLocation(property);
    const optional = property.questionToken !== undefined;
    return {
      name: property.name.getText(),
      type: propertyShape(declared, optional, checker, 0, new Set()),
      required: !optional,
      validators: validators(property),
      schema: zodSchemaOf(property.type, checker),
    };
  });
}

/** The parameters of a handler, sorted by what they read off the request. */
function parameters(method, checker) {
  const out = { body: undefined, bodyType: undefined, pathParams: [], query: [] };
  for (const parameter of method.parameters) {
    for (const { name, args } of decorators(parameter)) {
      if (name === 'Body') {
        out.bodyType = checker.typeToString(checker.getTypeAtLocation(parameter));
        out.body = bodyFields(parameter, checker);
      } else if (name === 'Param') {
        out.pathParams.push(stringLiteral(args[0] ?? ''));
      } else if (name === 'Query') {
        out.query.push(stringLiteral(args[0] ?? ''));
      } else if (name !== 'CurrentUser' && name !== 'KeyScopes') {
        // The two that read the verified key rather than the request: its owner, and the
        // scopes it carries. Neither is a parameter a caller sends, so neither is printed
        // here; what the second does to an answer shows in that answer's own shape.
        fail(`unknown parameter decorator @${name} on ${method.name.getText()}`);
      }
    }
  }
  return out;
}

// --- the routes themselves ---------------------------------------------------------

function routes({ checker, source }) {
  const cls = source.statements.find((s) => ts.isClassDeclaration(s) && s.name?.text === CLASS);
  if (!cls) fail(`no class ${CLASS} in ${CONTROLLER}`);

  const controller = decorators(cls).find((d) => d.name === 'Controller');
  if (!controller) fail(`${CLASS} carries no @Controller`);
  const base = stringLiteral(controller.args[0] ?? '');

  const found = [];
  for (const member of cls.members) {
    if (!ts.isMethodDeclaration(member)) continue;
    const own = decorators(member);
    const unknown = own.filter((d) => !KNOWN_METHOD_DECORATORS.includes(d.name));
    if (unknown.length > 0) {
      // A decorator this script has never seen may change what the route accepts or
      // answers, and guessing would put a wrong sentence in the reference. Stopping is
      // the point: the generator is a gate, so an unread decorator has to be read.
      fail(`unknown decorator @${unknown[0].name} on ${member.name.getText()}: teach me first`);
    }
    const verb = own.find((d) => VERBS.includes(d.name));
    if (!verb) continue;
    const scopes = own.find((d) => d.name === 'Scopes');
    if (!scopes || scopes.args.length === 0) {
      fail(`${member.name.getText()} declares no @Scopes: a key would reach it ungated`);
    }
    found.push({
      handler: member.name.getText(),
      verb: verb.name.toUpperCase(),
      path: `/${[base, stringLiteral(verb.args[0] ?? '')].filter(Boolean).join('/')}`,
      scopes: scopes.args.map(stringLiteral),
      ...parameters(member, checker),
      response: responseShape(member, checker),
      doc: docblock(member),
    });
  }
  if (found.length === 0) fail(`no routes read off ${CLASS}`);
  return found;
}

/** The first sentence of the handler's own docblock, when it has one. */
function docblock(method) {
  const text = ts.getJSDocCommentsAndTags(method).map((t) => ts.getTextOfJSDocComment(t.comment));
  const first = text.filter(Boolean).join(' ').trim();
  if (!first) return '';
  const sentence = /^[\s\S]*?[.!?](?=\s|$)/.exec(first)?.[0] ?? first;
  return sentence.replace(/\s+/g, ' ').trim();
}

// --- the reference ------------------------------------------------------------------

const cell = (text) => text.replace(/\|/g, '\\|');
const fence = (body) => ['```', body, '```'].join('\n');

function table(headers, rows) {
  return [
    `| ${headers.join(' | ')} |`,
    `| ${headers.map(() => '---').join(' | ')} |`,
    ...rows.map((r) => `| ${r.join(' | ')} |`),
  ].join('\n');
}

/**
 * The Starlight header, written by the generator because the page it sits on is.
 *
 * `title` is what the page announces and what its tab says; `sidebar.label` is the
 * shorter word the column has room for, and `sidebar.order` puts the reference after the
 * three pages that explain things, which is the order a reader needs them in. No heading
 * of level one is written into the body below: Starlight draws one from `title`, and a
 * second would be a page with two titles.
 */
function frontmatter(page) {
  return [
    '---',
    `title: ${page.title}`,
    `description: ${page.description}`,
    'sidebar:',
    `  label: ${page.label}`,
    '  order: 4',
    '---',
  ].join('\n');
}

function preamble(page, prefix, count) {
  return `${frontmatter(page)}

<!-- Generated from the code by \`pnpm api:reference\`. Do not edit by hand:
     \`public-api-reference.test.ts\` regenerates it and fails on any difference. -->

${page.note ? `${page.note}\n\n` : ''}${page.prose(prefix, count)}

Every route is authenticated by a bearer key and by nothing else. No cookie is consulted,
so a signed-in browser session reaches none of this without one:

\`\`\`
Authorization: Bearer sk_...
\`\`\`

A missing, unknown, revoked or expired key is answered \`401\`. A key that is valid but
does not carry the scope the route declares is answered \`403\`. That only happens
when the key is *called*, never when it is created, so a
key issued one scope short looks healthy until the route it cannot reach is the one asked
for. The table below is what a key has to be issued against.

Money and quantities are *sent* as decimal strings, never as JSON numbers: a number is a
double by the time it is read, and a quantity of coins loses its last digits on the way
in, so a JSON number is refused with \`400\` instead of being rounded. What comes back
says which it is shape by shape below: \`string (decimal)\` where the figure is a stored
column handed over untouched, a plain \`number\` where this API computed it.

A day is *sent* as the ten characters \`YYYY-MM-DD\`, a day the calendar has from 1900 to
tomorrow, which is what \`StatableDay\` means in the tables below. An instant is refused
with \`400\` rather than truncated, and that is deliberate: the body carries no offset, so a
server truncating one would be guessing, and a wrong guess would shift the day while the
request still succeeded.

Bodies go through a global validating pipe with \`whitelist\` and \`forbidNonWhitelisted\`,
so a key the route does not declare is refused by name with a \`400\` rather than ignored.`;
}

function scopeSection(prefix, found) {
  const scopes = new Map();
  for (const route of found) {
    for (const scope of route.scopes) {
      if (!scopes.has(scope)) scopes.set(scope, []);
      scopes.get(scope).push(`${route.verb} /${prefix}${route.path}`);
    }
  }
  const rows = [...scopes]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([scope, opens]) => [`\`${scope}\``, opens.map((r) => `\`${cell(r)}\``).join('<br>')]);
  return ['## Scopes', '', table(['Scope', 'What it opens'], rows)].join('\n');
}

function summary(prefix, found) {
  const rows = found.map((r) => [
    r.verb,
    `[\`/${prefix}${cell(r.path)}\`](#${anchor(prefix, r)})`,
    r.scopes.map((s) => `\`${s}\``).join(', '),
  ]);
  return ['## Every route', '', table(['Verb', 'Path', 'Scope required'], rows)].join('\n');
}

/**
 * The fragment the rendered heading answers to, by GitHub's own rule rather than by a
 * guess: punctuation is removed outright (so `/` and `:` leave nothing behind), spaces
 * become hyphens, and an existing hyphen stays.
 */
const anchor = (prefix, route) =>
  `${route.verb} /${prefix}${route.path}`
    .toLowerCase()
    .replace(/[^\w\- ]/g, '')
    .replace(/ /g, '-');

function routeSection(prefix, route) {
  const out = [`### ${route.verb} /${prefix}${route.path}`, ''];
  if (route.doc) out.push(route.doc, '');
  out.push(`Scope: \`${route.scopes.join('`, `')}\``, '');
  if (route.pathParams.length > 0) {
    out.push(`Path parameters: \`${route.pathParams.join('`, `')}\``, '');
  }
  if (route.query.length > 0) {
    out.push(`Query parameters: \`${route.query.join('`, `')}\``, '');
  }
  if (route.body) {
    out.push(`Body (\`${route.bodyType}\`):`, '', fence(bodyShape(route.body)), '');
    const rows = route.body
      .filter((f) => f.validators)
      .map((f) => [`\`${f.name}\``, cell(f.validators)]);
    if (rows.length > 0) out.push(table(['Field', 'Checked with'], rows), '');
    for (const field of route.body) {
      if (!field.schema) continue;
      // What `@IsArray` alone would leave unsaid: each line is parsed, and this is by
      // what. A `400` on an import is nearly always one of these checks.
      out.push(
        `Each \`${field.name}\` entry is parsed against \`${field.schema.name}\`:`,
        '',
        table(
          ['Field', 'Parsed with'],
          field.schema.fields.map((f) => [`\`${f.name}\``, cell(`\`${f.checks}\``)]),
        ),
        '',
      );
    }
  }
  out.push('Response:', '', fence(route.response), '');
  return out.join('\n');
}

/** The body as a caller writes it, one field per line, optional fields marked. */
function bodyShape(fields) {
  const lines = fields.map((f) => `${INDENT}${f.name}${f.required ? '' : '?'}: ${f.type}`);
  return ['{', ...lines.map(reindent), '}'].join('\n');
}

/** A multi-line field type is printed at its own depth, not at the document's. */
function reindent(line) {
  return line
    .split('\n')
    .map((l, i) => (i === 0 ? l : `${INDENT}${l}`))
    .join('\n');
}

/**
 * One page, header included. The controller is read once for all of them: `build` is the
 * expensive half of this script, and what it finds does not depend on which language the
 * header is written in.
 */
function render(page, built, prefix, found) {
  return [
    preamble(page, prefix, found.length),
    scopeSection(prefix, found),
    summary(prefix, found),
    '## The routes one by one',
    ...found.map((r) => routeSection(prefix, r)),
  ].join('\n\n');
}

/** The path a message names a page by: relative to the repository, as a reader types it. */
const shown = (page) => relative(REPO, page.out);

const built = build();
const prefix = globalPrefix();
const found = routes(built);

const written = [];
for (const page of PAGES) {
  written.push({
    page,
    formatted: await prettier.format(render(page, built, prefix, found), {
      ...(await prettier.resolveConfig(page.out)),
      filepath: page.out,
    }),
  });
}

if (process.argv.includes('--check')) {
  // Every page is compared, and the first one that parted company stops the run: a
  // language left behind is exactly the drift this mode exists to catch.
  for (const { page, formatted } of written) {
    const current = (() => {
      try {
        return readFileSync(page.out, 'utf8');
      } catch {
        return '';
      }
    })();
    if (current === formatted) continue;
    console.error(
      `api-reference: ${shown(page)} no longer matches the code. Run \`pnpm api:reference\`.`,
    );
    console.error(firstDifference(current, formatted));
    process.exit(1);
  }
  // One line per page, each ending on the words `public-api-reference.test.ts` looks for.
  for (const { page } of written) console.log(`api-reference: ${shown(page)} matches the code`);
  process.exit(0);
}

for (const { page, formatted } of written) {
  writeFileSync(page.out, formatted);
  console.log(`api-reference: wrote ${shown(page)}`);
}

/** Where the file on disk and the code part company, in the words of both. */
function firstDifference(current, wanted) {
  const a = current.split('\n');
  const b = wanted.split('\n');
  for (let i = 0; i < Math.max(a.length, b.length); i += 1) {
    if (a[i] !== b[i]) {
      return [
        `  first difference at line ${i + 1}:`,
        `  on disk: ${a[i] ?? '(end of file)'}`,
        `  in code: ${b[i] ?? '(end of file)'}`,
      ].join('\n');
    }
  }
  return '  files differ in trailing whitespace only';
}
