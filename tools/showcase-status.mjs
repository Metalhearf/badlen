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
 * It is a proxy and it knows it, the same way the translation report does: a commit that
 * reformats a component marks a capture late and asks for a retake that changes nothing,
 * and a change the screen does not draw at rest -- a dialog, an error state -- does the
 * same. What it cannot miss is the expensive case, a control redrawn under a set nobody
 * came back to.
 *
 * Two things it does not see, and both are on purpose. The demonstration account's own
 * drift, which moves dates and the month in progress without any commit: that is what
 * makes a pixel comparison useless here, since it fires every day on nothing. And a
 * screen's data coming from the API, where a change in `apps/api` can move a figure
 * without touching a module of the web app.
 *
 * A report rather than a test, for the reason written in the translation one: a gate that
 * goes red on the commit which has done nothing wrong is a gate people learn to skip.
 * `--check` exits 1 for whoever wires it into a job of their own, and
 * `.github/workflows/showcase-freshness.yml` is that job, on a schedule.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ACCOUNT_CATEGORIES } from '../packages/shared/dist/index.js';

const REPO = join(dirname(fileURLToPath(import.meta.url)), '..');
const WEB = join(REPO, 'apps/web/src');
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
    /const (\w+) = lazy\(\s*\(\) =>\s*import\('([^']+)'/g,
  )) {
    modules.set(name, spec);
  }
  for (const [, names, spec] of text.matchAll(/import \{([^}]+)\} from '(\.[^']+)'/g)) {
    for (const name of names.split(',')) modules.set(name.trim(), spec);
  }

  // `path={X}` is written three ways here: a constant of wealthScreen.ts, the `key` of the
  // map over the categories, and a template built from that same key.
  const constants = new Map();
  for (const [, name, value] of readFileSync(join(WEB, 'lib/wealthScreen.ts'), 'utf8').matchAll(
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

const EXTENSIONS = ['.tsx', '.ts', '/index.tsx', '/index.ts', ''];

function resolveSpec(from, spec) {
  const base = spec.startsWith('.')
    ? resolve(dirname(from), spec)
    : spec.startsWith('@/')
      ? join(WEB, spec.slice(2))
      : null;
  if (!base) return null;
  for (const extension of EXTENSIONS) {
    const file = base + extension;
    if (existsSync(file) && statSync(file).isFile()) return file;
  }
  return null;
}

/**
 * Every module reachable from an entry. `lazy` is where the router splits the application,
 * so the shell is walked without crossing a dynamic import and a page with them.
 */
function closure(entry, { dynamic }) {
  const seen = new Set();
  const queue = [entry];
  while (queue.length) {
    const file = queue.pop();
    if (seen.has(file) || /\.test\.tsx?$/.test(file)) continue;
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
const sourceDates = lastTouched('apps/web/src', 'packages/shared/src');
const captureDates = lastTouched(SHOWCASE);
const shell = closure(join(WEB, 'main.tsx'), { dynamic: false });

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
  for (const language of LANGUAGES) {
    const image = `${SHOWCASE}/${language}/${shot.name}.webp`;
    const taken = takenAt(language, shot.name) ?? captureDates.get(image) ?? 0;
    if (!taken) {
      unseen.push(image);
      continue;
    }
    const sources = new Set([...shell, ...page, ...locales(page, language)]);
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
