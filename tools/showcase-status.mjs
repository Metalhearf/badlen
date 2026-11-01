#!/usr/bin/env node
/**
 * Which showcase captures are older than the screens they photograph.
 *
 * An image never fails a test. `docs/showcase/` was retaken on 2026-10-13 and the period
 * control was redrawn twelve hours later: the set went on promising ten chips, on the
 * documentation site, on the front page and in the material a video is cut from, and
 * nothing said so until somebody looked at one.
 *
 * The question is the same one `translation-status.mjs` asks of the French pages, with the
 * same answer: the date of the last commit that touched each side. A capture committed
 * before the newest commit that touched the sources of the screen it shows is suspect.
 *
 * What a screen's sources are, here: the shell every capture holds (`main.tsx` and what it
 * reaches without crossing a `lazy` boundary, which is the router's own split), plus the
 * page the route mounts and everything it imports, plus the locale files of the namespaces
 * that closure names. About fifty of the two hundred and seventy modules of the web app,
 * so a change to one page leaves the other captures alone.
 *
 * A screen is more than its modules, though, and what it draws is data. So three more
 * sources answer by the same dates. The API modules behind it, reached by matching every
 * path the screen's own closure spells to the controller that answers that prefix, which
 * keeps the subset: the performance screens follow `analytics`, the budget ones `budget`.
 * The shared package, by the names a module imports from it rather than through its
 * barrel, which re-exports all of them and would put the payroll behind every capture.
 * And the demonstration seed, with the taxonomy and the model it writes from: one account
 * is what all eighty-six photograph, so there is no subset to name and a commit there
 * marks every one of them.
 *
 * It is a proxy and it knows it, the same way the translation report does: a commit that
 * reformats a component marks a capture late and asks for a retake that changes nothing,
 * and a change the screen does not draw at rest -- a dialog, an error state -- does the
 * same. What it cannot miss is the expensive case, a control redrawn under a set nobody
 * came back to.
 *
 * One thing it does not see, on purpose: the demonstration account's own drift, which
 * moves dates and the month in progress without any commit. That is what makes a pixel
 * comparison useless here, since it would fire every day on nothing.
 *
 * A report rather than a test, for the reason written in the translation one: a gate that
 * goes red on the commit which has done nothing wrong is a gate people learn to skip.
 * `--check` exits 1 for whoever wires it into a job of their own, and
 * `.github/workflows/showcase-freshness.yml` is that job, on a schedule.
 */
import ts from 'typescript';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ACCOUNT_CATEGORIES } from '../packages/shared/dist/index.js';

const REPO = join(dirname(fileURLToPath(import.meta.url)), '..');
const WEB = join(REPO, 'apps/web/src');
const API = join(REPO, 'apps/api/src');
const SHARED = join(REPO, 'packages/shared/src');
const SHOWCASE = 'docs/showcase';
const LANGUAGES = ['fr', 'en'];

const git = (...args) => execFileSync('git', args, { cwd: REPO, encoding: 'utf8' });
const day = (seconds) => new Date(seconds * 1000).toISOString().slice(0, 16).replace('T', ' ');
const stop = (why) => {
  console.error(why);
  process.exit(2);
};

/**
 * The last commit date of every tracked file under a directory, in one spawn. `--name-only`
 * repeats a path once per commit and the log is newest first, so the first time a path
 * appears carries its latest date.
 */
function lastTouched(...dirs) {
  const dates = new Map();
  let at = 0;
  for (const line of git('log', '--format=%ct', '--name-only', '--', ...dirs).split('\n')) {
    if (/^\d+$/.test(line)) at = Number(line);
    else if (line && !dates.has(line)) dates.set(line, at);
  }
  return dates;
}

/* ------------------------------------------------- what each capture is of, */

/** The entries of `showcase.mjs`, read from the file that takes them. */
function shots() {
  const text = readFileSync(join(REPO, 'tools/showcase.mjs'), 'utf8');
  const start = text.indexOf('const SHOTS = [');
  if (start < 0) stop('tools/showcase.mjs no longer declares SHOTS: nothing to hold.');
  const found = [];
  let depth = 0;
  let from = 0;
  for (let i = text.indexOf('[', start); i < text.length; i += 1) {
    if (text[i] === '{') {
      if (depth === 0) from = i;
      depth += 1;
    } else if (text[i] === '}') {
      depth -= 1;
      if (depth === 0) found.push(text.slice(from, i));
    } else if (text[i] === ']' && depth === 0) break;
  }
  const entries = found
    .map((body) => ({
      name: body.match(/\bname: '([^']+)'/)?.[1],
      route: body.match(/\broute: '([^']*)'/)?.[1],
    }))
    .filter((shot) => shot.name !== undefined);
  // The count is what tells a drifted parse from an honest read: both are read off the
  // same file, so they can only disagree if the shape above stopped matching.
  const declared = (text.slice(start).match(/\bname: '/g) ?? []).length;
  if (entries.length !== declared) {
    stop(`read ${entries.length} entries of showcase.mjs where it declares ${declared}.`);
  }
  for (const shot of entries) {
    if (shot.route === undefined) stop(`the ${shot.name} entry of showcase.mjs declares no route.`);
  }
  return entries;
}

/** Every route the app declares, as `path` -> the module its element comes from. */
function routes() {
  const text = readFileSync(join(WEB, 'App.tsx'), 'utf8');
  const modules = new Map();
  for (const [, name, spec] of text.matchAll(
    /const (\w+) = (?:retryingLazy|lazy)\(\s*\(\) =>\s*import\('([^']+)'/g,
  )) {
    modules.set(name, spec);
  }
  // The protected pages go through `routeChunks.ts`, which sits beside App.tsx.
  const chunks = new Map(
    readFileSync(join(WEB, 'routeChunks.ts'), 'utf8')
      .matchAll(/(\w+): \(\) => import\('([^']+)'\)/g)
      .map(([, page, spec]) => [page, spec]),
  );
  for (const [, name, page] of text.matchAll(
    /const (\w+) = (?:retryingLazy|lazy)\(\s*\(\) =>\s*pages\.(\w+)\(\)/g,
  )) {
    if (chunks.has(page)) modules.set(name, chunks.get(page));
  }
  for (const [, names, spec] of text.matchAll(/import \{([^}]+)\} from '(\.[^']+)'/g)) {
    for (const name of names.split(',')) modules.set(name.trim(), spec);
  }

  // `path={X}` is written three ways here: a constant of wealthAddress.ts, the `key` of the
  // map over the categories, and a template built from that same key.
  const constants = new Map();
  for (const [, name, value] of readFileSync(join(WEB, 'lib/wealthAddress.ts'), 'utf8').matchAll(
    /export const (\w+) = '([^']+)'/g,
  )) {
    constants.set(name, value);
  }

  const found = new Map();
  for (const match of text.matchAll(
    /<Route\s+(index|path="([^"]*)"|path=\{(\w+)\}|path=\{`([^`]*)`\})[\s\S]{0,120}?element=\{<(\w+)/g,
  )) {
    const [, head, literal, identifier, template, component] = match;
    const module = modules.get(component);
    if (!module) continue;
    const paths =
      head === 'index'
        ? ['']
        : literal !== undefined
          ? [literal]
          : identifier === 'key'
            ? ACCOUNT_CATEGORIES
            : identifier !== undefined
              ? [constants.get(identifier)].filter(Boolean)
              : ACCOUNT_CATEGORIES.map((key) => template.replaceAll('${key}', key));
    for (const path of paths) found.set(path.replace(/^\//, ''), module);
  }
  return found;
}

/** The module a route mounts, `:param` segments matching anything. */
function pageOf(route, declared) {
  const wanted = route.replace(/^\/|\/$/g, '').split('/');
  for (const [path, module] of declared) {
    const segments = path.split('/');
    if (path === '' && route === '') return module;
    if (segments.length !== wanted.length) continue;
    if (segments.every((s, i) => s === wanted[i] || s.startsWith(':'))) return module;
  }
  return null;
}

/* ------------------------------------------------- what a screen is made of, */

const EXTENSIONS = ['.tsx', '.ts', '/index.tsx', '/index.ts', '.js', ''];

function resolveSpec(from, spec) {
  const base = spec.startsWith('.')
    ? resolve(dirname(from), spec)
    : spec.startsWith('@/')
      ? join(WEB, spec.slice(2))
      : null;
  if (!base) return null;
  for (const extension of EXTENSIONS) {
    // `packages/shared` is written for NodeNext, where a sibling reads `./money.js`.
    const file = base.replace(/\.js$/, '') + extension;
    if (existsSync(file) && statSync(file).isFile()) return file;
  }
  return null;
}

/**
 * Which module of the shared package each of its names comes from.
 *
 * `index.ts` re-exports all of them, so walking that barrel would put the whole package
 * behind every screen and mark all eighty-six captures for a comment in the payroll. The
 * names a module asks for are what it draws.
 */
function sharedExports() {
  const found = new Map();
  for (const entry of readdirSync(SHARED)) {
    if (!entry.endsWith('.ts') || entry === 'index.ts' || entry.includes('.test.')) continue;
    const file = join(SHARED, entry);
    const declarations =
      /^export (?:abstract )?(?:async )?(?:const|let|function|class|type|interface|enum) (\w+)/gm;
    for (const [, name] of readFileSync(file, 'utf8').matchAll(declarations)) found.set(name, file);
  }
  if (found.size < 100) stop(`read ${found.size} names of packages/shared: the shape has moved.`);
  return found;
}

const SHARED_EXPORTS = sharedExports();

/**
 * Every module reachable from an entry. `lazy` is where the router splits the application,
 * so the shell is walked without crossing a dynamic import and a page with them.
 */
function closure(entry, { dynamic }) {
  const seen = new Set();
  const queue = [entry];
  while (queue.length) {
    const file = queue.pop();
    if (seen.has(file) || /\.test\.tsx?$/.test(file) || file.includes('/generated/')) continue;
    seen.add(file);
    if (!/\.tsx?$/.test(file)) continue;
    const text = readFileSync(file, 'utf8');
    // The third shape is `import './index.css'`, which is where a page's ground is drawn.
    for (const [, statik, lazily, sideEffect] of text.matchAll(
      /from\s*'([^']+)'|import\(\s*'([^']+)'|import\s+'([^']+)'/g,
    )) {
      if (lazily !== undefined && !dynamic) continue;
      const target = resolveSpec(file, statik ?? lazily ?? sideEffect);
      if (target) queue.push(target);
    }
    for (const [, clause] of text.matchAll(/\{([^}]*)\}\s*from\s*'@badlen\/shared'/g)) {
      for (const name of clause.split(',')) {
        const module = SHARED_EXPORTS.get(
          name
            .trim()
            .replace(/^type\s+/, '')
            .split(/\s+as\s+/)[0],
        );
        if (module) queue.push(module);
      }
    }
  }
  return seen;
}

/** The locale files of every namespace the closure asks `useTranslation` for. */
function locales(files, language) {
  const found = new Set();
  for (const file of files) {
    if (!/\.tsx?$/.test(file)) continue;
    for (const [, names] of readFileSync(file, 'utf8').matchAll(/useTranslation\(([^)]*)\)/g)) {
      for (const [, namespace] of names.matchAll(/'([^']+)'/g)) {
        const json = join(WEB, 'i18n/locales', language, `${namespace}.json`);
        if (existsSync(json)) found.add(json);
      }
    }
  }
  return found;
}

/* ------------------------------------------------- where its figures come from, */

const parsed = new Map();
const parse = (file) => {
  if (!parsed.has(file)) {
    parsed.set(file, ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest));
  }
  return parsed.get(file);
};

/** Every controller of the API, by the prefix it answers on. */
function controllers() {
  const found = new Map();
  for (const line of git('ls-files', 'apps/api/src').trim().split('\n')) {
    if (!line.endsWith('.controller.ts')) continue;
    const file = join(REPO, line);
    for (const node of parse(file).statements) {
      if (!ts.isClassDeclaration(node)) continue;
      for (const decorator of ts.getDecorators(node) ?? []) {
        const call = decorator.expression;
        if (!ts.isCallExpression(call) || call.expression.getText(parse(file)) !== 'Controller') {
          continue;
        }
        const first = call.arguments[0];
        if (first && ts.isStringLiteralLike(first)) found.set(first.text, file);
      }
    }
  }
  if (found.size < 20) stop(`read ${found.size} controllers of apps/api: the shape has moved.`);
  return found;
}

/**
 * The first segment of every path a module spells.
 *
 * Off the syntax tree, for the reason `controller-routes.ts` states: `/positions` and
 * `/budget` sit in a doc comment of `wealthScreen.ts` and of `navigation.ts`, and a
 * pattern over the text read both as requests and gave every capture two controllers it
 * never calls. A string equal to a route the application declares is the other half of
 * that pair, a link rather than a request: the sidebar points at `/budget` and the budget
 * page asks `/budget?...`.
 */
function segmentsOf(file) {
  const found = new Set();
  const read = (node) => {
    const text = ts.isStringLiteralLike(node) || ts.isTemplateHead(node) ? node.text : undefined;
    if (text?.startsWith('/') && !LINKS.has(text.slice(1)))
      found.add(text.slice(1).split(/[/?]/)[0]);
    ts.forEachChild(node, read);
  };
  read(parse(file));
  return found;
}

/** The controller behind each path these modules ask for, and everything it imports. */
function apiBehind(files) {
  const found = new Set();
  for (const file of files) {
    if (!/\.tsx?$/.test(file)) continue;
    for (const segment of segmentsOf(file)) {
      const controller = CONTROLLERS.get(segment);
      if (!controller) continue;
      if (!served.has(segment)) served.set(segment, closure(controller, { dynamic: true }));
      for (const module of served.get(segment)) found.add(module);
    }
  }
  return found;
}

/* --------------------------------------------------------------- the report, */

/**
 * When a run took an image, as `showcase.mjs` records it. The image's own last commit is
 * the fallback for a set taken before that record existed, and it is the weaker of the
 * two: a retake that comes back byte for byte writes no commit.
 */
const records = new Map(
  LANGUAGES.map((language) => {
    const file = join(REPO, SHOWCASE, language, 'taken.json');
    return [language, existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {}];
  }),
);
const takenAt = (language, name) => {
  const written = records.get(language)[name];
  return written ? Math.floor(Date.parse(written) / 1000) : null;
};

const declared = routes();
const CONTROLLERS = controllers();
const LINKS = new Set(declared.keys());
const served = new Map();
const sourceDates = lastTouched('apps/web/src', 'apps/api/src', 'packages/shared/src');
const captureDates = lastTouched(SHOWCASE);
const shell = closure(join(WEB, 'main.tsx'), { dynamic: false });
// The one account all eighty-six captures photograph, with the taxonomy it seeds.
const seed = closure(join(API, 'demo/demo-seed.service.ts'), { dynamic: true });

const newest = (files) => {
  let at = 0;
  let where = null;
  for (const file of files) {
    const date = sourceDates.get(relative(REPO, file)) ?? 0;
    if (date > at) {
      at = date;
      where = file;
    }
  }
  return { at, where };
};

const late = [];
const unseen = [];
let fresh = 0;
for (const shot of shots()) {
  const module = pageOf(shot.route, declared);
  if (!module) stop(`no route of App.tsx answers /${shot.route}, which ${shot.name} is taken on.`);
  const page = closure(resolveSpec(join(WEB, 'App.tsx'), module), { dynamic: true });
  const api = apiBehind([...shell, ...page]);
  for (const language of LANGUAGES) {
    const image = `${SHOWCASE}/${language}/${shot.name}.webp`;
    const taken = takenAt(language, shot.name) ?? captureDates.get(image) ?? 0;
    if (!taken) {
      unseen.push(image);
      continue;
    }
    const sources = new Set([...shell, ...page, ...locales(page, language), ...api, ...seed]);
    const { at, where } = newest(sources);
    if (at > taken) late.push({ image, taken, at, where, files: sources.size });
    else fresh += 1;
  }
}

const subject = (file) => git('log', '-1', '--format=%s', '--', relative(REPO, file)).trim();
if (late.length) {
  console.log(`\n${late.length} capture(s) plus vieille(s) que l'écran qu'elles montrent :`);
  for (const row of late.sort((a, b) => a.at - b.at)) {
    const image = row.image.slice(SHOWCASE.length + 1);
    console.log(`  ${image.padEnd(36)} prise ${day(row.taken)} · écran ${day(row.at)}`);
    console.log(`  ${' '.repeat(36)} ${relative(REPO, row.where)} · ${subject(row.where)}`);
  }
}
if (unseen.length) {
  console.log(`\n${unseen.length} capture(s) pas encore commise(s) :`);
  for (const image of unseen) console.log(`  ${image}`);
}

console.log(
  `\n${fresh + late.length} capture(s) · ${fresh} à jour · ${late.length} en retard` +
    `${unseen.length ? ` · ${unseen.length} pas encore commise(s)` : ''}`,
);
if (late.length) console.log(`\nÀ refaire : pnpm showcase (tools/README.md tient la recette).`);

if (process.argv.includes('--check') && late.length > 0) process.exitCode = 1;
