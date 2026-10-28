import { readFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { ACCOUNT_CATEGORIES } from '@badlen/shared';

/**
 * Every address the router answers, read from the router itself.
 *
 * An inventory typed out here is a list that does not follow: `/objectifs`, eight of the
 * ten category pages, three settings tabs and one tool can ship without ever entering it,
 * and two suites then walk what they believe is "every page of the app" and audit none of
 * them. So App.tsx is
 * parsed instead, and what cannot be visited from the declaration alone, a route with
 * a parameter in it, has to be named in `PARAM_SAMPLES` or in `UNVISITED` with the
 * reason. A route that is in neither fails `coverageGaps`, which is what makes the page
 * added tomorrow enter the walk without anybody remembering to add it.
 */

const APP_FILE = fileURLToPath(new URL('../src/App.tsx', import.meta.url));

/** A path the router declares, as it declares it: parameters and all. */
export interface DeclaredRoute {
  /** Absolute, with `:param` segments left in place. The catch-all is `/*`. */
  path: string;
  /** Whether it sits under `ProtectedRoute` and so needs a session. */
  guarded: boolean;
}

/** The arrays a `.map` over routes may iterate. An unknown one stops the parse. */
const ITERABLES: Record<string, readonly string[]> = { ACCOUNT_CATEGORIES };

function parse(file: string): ts.SourceFile {
  return ts.createSourceFile(
    file,
    readFileSync(file, 'utf8'),
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );
}

/**
 * The string a `path={SOME_CONSTANT}` stands for, read from the module it comes from.
 *
 * Only `export const NAME = '...'` is understood, which is the shape the two route keys
 * are written in; anything else lands in the caller's throw rather than being guessed.
 */
function importedString(source: ts.SourceFile, name: string): string | null {
  for (const statement of source.statements) {
    if (!ts.isImportDeclaration(statement)) continue;
    const bindings = statement.importClause?.namedBindings;
    if (!bindings || !ts.isNamedImports(bindings)) continue;
    if (!bindings.elements.some((element) => element.name.text === name)) continue;
    const specifier = (statement.moduleSpecifier as ts.StringLiteral).text;
    if (!specifier.startsWith('.')) continue;
    const base = resolve(dirname(source.fileName), specifier);
    for (const candidate of [`${base}.ts`, `${base}.tsx`, `${base}/index.ts`]) {
      if (!existsSync(candidate)) continue;
      const found = new RegExp(`export const ${name}\\s*=\\s*'([^']*)'`).exec(
        readFileSync(candidate, 'utf8'),
      );
      if (found) return found[1]!;
    }
  }
  return null;
}

type Bindings = Record<string, readonly string[]>;

/** Every string a `path=` expression can stand for. Anything unreadable throws. */
function pathValues(source: ts.SourceFile, node: ts.Node, bound: Bindings): string[] {
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return [node.text];
  if (ts.isJsxExpression(node)) {
    if (!node.expression) throw new Error('a Route carries an empty path expression');
    return pathValues(source, node.expression, bound);
  }
  if (ts.isIdentifier(node)) {
    const boundTo = bound[node.text];
    if (boundTo) return [...boundTo];
    const constant = importedString(source, node.text);
    if (constant !== null) return [constant];
    throw new Error(`Route path names ${node.text}, which this parser cannot resolve`);
  }
  if (ts.isTemplateExpression(node)) {
    let heads = [node.head.text];
    for (const span of node.templateSpans) {
      const values = pathValues(source, span.expression, bound);
      heads = heads.flatMap((head) => values.map((value) => head + value + span.literal.text));
    }
    return heads;
  }
  throw new Error(`unsupported Route path expression: ${ts.SyntaxKind[node.kind]}`);
}

function join(prefix: string, segment: string): string {
  if (segment === '') return prefix;
  const absolute = segment.startsWith('/') ? segment : `/${segment}`;
  return prefix === '/' ? absolute : `${prefix}${absolute}`;
}

function attribute(node: ts.JsxSelfClosingElement | ts.JsxOpeningElement, name: string) {
  return node.attributes.properties
    .filter(ts.isJsxAttribute)
    .find((property) => property.name.getText() === name);
}

/** The route table of App.tsx, in declaration order. */
export function declaredRoutes(): DeclaredRoute[] {
  const source = parse(APP_FILE);
  const routes: DeclaredRoute[] = [];

  const walk = (node: ts.Node, prefix: string, guarded: boolean, bound: Bindings): void => {
    let scope = bound;
    if (
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression) &&
      node.expression.name.text === 'map'
    ) {
      const callback = node.arguments[0];
      const parameter =
        callback && (ts.isArrowFunction(callback) || ts.isFunctionExpression(callback))
          ? callback.parameters[0]?.name
          : undefined;
      if (parameter && ts.isIdentifier(parameter)) {
        const iterated = node.expression.expression;
        if (!ts.isIdentifier(iterated)) throw new Error('a route loop iterates an expression');
        const values = ITERABLES[iterated.text];
        if (!values) throw new Error(`routes are mapped over ${iterated.text}, which is unknown`);
        scope = { ...scope, [parameter.text]: values };
      }
    }

    const opening = ts.isJsxElement(node)
      ? node.openingElement
      : ts.isJsxSelfClosingElement(node)
        ? node
        : null;
    if (!opening || opening.tagName.getText() !== 'Route') {
      ts.forEachChild(node, (child) => walk(child, prefix, guarded, scope));
      return;
    }

    const element = attribute(opening, 'element');
    const nowGuarded =
      guarded || (element?.initializer?.getText().includes('ProtectedRoute') ?? false);
    const declared = attribute(opening, 'path');
    const paths = declared?.initializer
      ? pathValues(source, declared.initializer, scope).map((value) => join(prefix, value))
      : [prefix];
    if (declared || attribute(opening, 'index'))
      for (const path of paths) routes.push({ path, guarded: nowGuarded });

    // The attributes can hold routes of their own (`element={<Navigate .../>}` does not,
    // but nothing stops one), and the children are the nested table.
    ts.forEachChild(opening, (child) => walk(child, prefix, guarded, scope));
    if (ts.isJsxElement(node))
      for (const child of node.children) walk(child, paths[0]!, nowGuarded, scope);
  };

  walk(source, '/', false, {});
  // `/immobilier` is declared twice on purpose, once for the page of its own, once by
  // the loop over the categories, and one address is one page whatever declares it.
  const seen = new Set<string>();
  return routes.filter((route) => {
    const key = `${route.guarded}${route.path}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** The string values of one property across an exported array of object literals. */
function propertyValues(file: URL, exported: string, property: string): string[] {
  const source = parse(fileURLToPath(file));
  const values: string[] = [];
  const walk = (node: ts.Node): void => {
    if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.name.text === exported &&
      node.initializer
    ) {
      const collect = (inner: ts.Node): void => {
        if (ts.isPropertyAssignment(inner) && inner.name.getText() === property) {
          if (!ts.isStringLiteral(inner.initializer))
            throw new Error(`${exported}.${property} is not a literal`);
          values.push(inner.initializer.text);
        }
        ts.forEachChild(inner, collect);
      };
      collect(node.initializer);
      return;
    }
    ts.forEachChild(node, walk);
  };
  walk(source);
  if (values.length === 0) throw new Error(`no ${exported}.${property} found in ${file.pathname}`);
  return values;
}

/** The tools, read from the registry the router mounts rather than listed again. */
const TOOL_SLUGS = propertyValues(
  new URL('../src/components/tools/registry.tsx', import.meta.url),
  'TOOLS',
  'slug',
);

/** The course chapters, read from the content the app renders rather than listed. */
const COURSE_CHAPTERS = (
  JSON.parse(
    readFileSync(new URL('../src/i18n/locales/fr/course.json', import.meta.url), 'utf8'),
  ) as { chapters: { slug: string; lessons: { id: string }[] }[] }
).chapters;

const CHAPTER_SLUGS = COURSE_CHAPTERS.map((chapter) => chapter.slug);

/**
 * The first lesson of each chapter: the rewritten chapter opens on one with its worked
 * example, the others on a former section, which are the two shapes a lesson comes in.
 */
const LESSON_SAMPLES = COURSE_CHAPTERS.map(
  (chapter) => `/apprendre/cours/${chapter.slug}/${chapter.lessons[0]!.id}`,
);

/**
 * One address per declared route that carries a parameter, since a pattern cannot be
 * navigated to. A page reached by several of them is walked once: what an audit reads
 * is the component, and `/livret/mouvements` renders what `/investissement/mouvements`
 * renders with another list in it.
 */
const PARAM_SAMPLES: Record<string, string[]> = {
  '/immobilier/:tab': ['/immobilier/mouvements'],
  '/investissement/:tab': ['/investissement/mouvements'],
  '/ajouter/:kind': ['/ajouter/courant', '/ajouter/titres', '/ajouter/crypto'],
  '/outils/:slug': TOOL_SLUGS.map((slug) => `/outils/${slug}`),
  '/apprendre/cours/:slug': CHAPTER_SLUGS.map((slug) => `/apprendre/cours/${slug}`),
  '/apprendre/cours/:slug/:lesson': LESSON_SAMPLES,
  '/*': ['/pas-une-route'],
};

/**
 * The declared routes no listed address reaches, each with the reason. An entry here is
 * a page that is not audited, which is why the reason has to be written down.
 */
export const UNVISITED: Record<string, string> = Object.fromEntries(
  ACCOUNT_CATEGORIES.flatMap((category) => [
    ...(category === 'investissement' || category === 'immobilier'
      ? []
      : [
          [
            `/${category}/:tab`,
            'the tab bar of a category, already walked on /investissement and /immobilier',
          ] as const,
        ]),
    [
      `/${category}/compte/:accountId`,
      'one account, and its id belongs to the seeded data; accounts.spec.ts opens it by clicking',
    ] as const,
    [
      `/${category}/compte/:accountId/:tab`,
      'the tabs of one account, reached the same way and for the same reason',
    ] as const,
  ]),
);

/** Addresses worth visiting that are not routes of their own: a query changes the page. */
const EXTRA_VISITS = [
  // The vocabulary of one card, opened by the query a cross reference carries: the
  // definitions are collapsed until something asks for them, so walking the cards alone
  // would audit sixteen closed disclosures and none of the sixty rows behind them.
  '/apprendre/concepts?terme=taux-de-retrait',
];

function concrete(routes: DeclaredRoute[], guarded: boolean): string[] {
  const out: string[] = [];
  for (const route of routes) {
    if (route.guarded !== guarded) continue;
    if (UNVISITED[route.path]) continue;
    const sampled = PARAM_SAMPLES[route.path];
    if (sampled) out.push(...sampled);
    else if (!route.path.includes(':') && !route.path.includes('*')) out.push(route.path);
  }
  return [...new Set(out)];
}

const DECLARED = declaredRoutes();

/** Reachable without a session. The two link routes need a token to render their form. */
export const PUBLIC_ROUTES = concrete(DECLARED, false).map((route) =>
  route === '/reinitialiser' || route === '/confirmer-adresse' ? `${route}?token=deadbeef` : route,
);

/** Everything behind the sign-in, the 404 page included. */
export const APP_ROUTES = [...concrete(DECLARED, true), ...EXTRA_VISITS];

function matches(pattern: string, url: string): boolean {
  const body = pattern
    .split('/')
    .map((segment) =>
      segment.startsWith(':')
        ? '[^/]+'
        : segment === '*'
          ? '.*'
          : segment.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'),
    )
    .join('/');
  return new RegExp(`^${body}$`).test(url.split('?')[0]!);
}

/**
 * The declared routes that neither a walked address nor `UNVISITED` accounts for.
 *
 * Empty is the contract: a route added to App.tsx without a way of reaching it shows up
 * here, and the test that reads this fails rather than the suites quietly walking one
 * page fewer.
 */
export function coverageGaps(): string[] {
  const visited = [...APP_ROUTES, ...PUBLIC_ROUTES];
  return DECLARED.filter(
    (route) => !UNVISITED[route.path] && !visited.some((url) => matches(route.path, url)),
  ).map((route) => route.path);
}
