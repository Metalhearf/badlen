/**
 * Takes the two bites out of the runtime closure that `pnpm deploy --prod` leaves
 * behind, and refuses to be quiet about either.
 *
 * Both are the same kind of work -- deleting files out of somebody else's package --
 * and that is exactly the kind of cleanup that rots: a list of names typed into a
 * Dockerfile keeps matching nothing the day the names move, the image grows back and
 * nobody is told. So neither step here has a name typed into it. Each derives what it
 * keeps from something the build itself produced, and each exits non-zero when that
 * derivation comes up empty, which is the only way a pruning step can be trusted a
 * year from now.
 *
 * Step one, the unreachable packages. The production closure is laid out with every
 * package in `node_modules/.pnpm/<id>` and reached only through symlinks, so what a
 * server can `require` is precisely what the links lead to. An optional peer is enough
 * to pull a whole subtree into that directory without anything linking to it: the
 * Prisma CLI is declared by the client as one, so the CLI, its Studio, its WebAssembly
 * development database and their dependencies were shipped with no way to load them.
 * This walks the links and deletes what they never reach.
 *
 * Step two, the query compilers. The database client ships one compiled query compiler
 * per database engine it supports, each carried twice, and this application talks to
 * one engine. The compiled client in `dist` names the compilers it imports, in full, so
 * that is what is read to decide which to keep.
 *
 * Usage: node tools/prune-runtime-image.mjs <deployed root>
 */
import { readdirSync, readFileSync, realpathSync, rmSync, statSync } from 'node:fs';
import { dirname, join, sep } from 'node:path';

function die(message) {
  console.error(`prune-runtime-image: ${message}`);
  process.exit(1);
}

function say(message) {
  console.log(`prune-runtime-image: ${message}`);
}

const root = process.argv[2];
if (!root) die('usage: node tools/prune-runtime-image.mjs <deployed root>');

/** Every file under a directory, in one flat list. */
function walk(dir) {
  const out = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(path));
    else out.push(path);
  }
  return out;
}

/**
 * The packages a `node_modules` directory offers, scopes included and bookkeeping
 * entries (`.bin`, `.pnpm`, `.modules.yaml`) left out.
 */
function packagesIn(dir) {
  const out = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith('.')) continue;
    const path = join(dir, entry.name);
    if (entry.name.startsWith('@') && entry.isDirectory()) out.push(...packagesIn(path));
    else out.push(path);
  }
  return out;
}

function resolved(path) {
  try {
    return realpathSync(path);
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------- unreachable packages

const modules = join(root, 'node_modules');
const store = resolved(join(modules, '.pnpm'));
if (!store) {
  die(
    `${modules} holds no .pnpm directory. The install is not laid out the way this ` +
      'script walks it; read how it resolves packages before deleting any of them.',
  );
}

const entries = packagesIn(modules)
  .map(resolved)
  .filter((path) => path !== null);
if (entries.length === 0) {
  die(`nothing is linked into ${modules}. Nothing was deployed, or the layout moved.`);
}

// A package's own dependencies are its siblings in the `node_modules` it sits in, so
// walking the graph is walking those directories.
const reached = new Set();
const queue = [...entries];
while (queue.length > 0) {
  const pkg = queue.pop();
  if (reached.has(pkg)) continue;
  reached.add(pkg);
  // One level up for a plain name, two for a scoped one.
  let siblings = dirname(pkg);
  if (!siblings.endsWith(`${sep}node_modules`)) siblings = dirname(siblings);
  try {
    statSync(siblings);
  } catch {
    continue;
  }
  for (const path of packagesIn(siblings)) {
    const real = resolved(path);
    if (real !== null) queue.push(real);
  }
}

const live = new Set();
for (const path of reached) {
  if (path.startsWith(store + sep)) live.add(path.slice(store.length + 1).split(sep)[0]);
}
if (live.size === 0) {
  die(`no linked package resolves into ${store}. The layout moved.`);
}

let unreachable = 0;
for (const name of readdirSync(store)) {
  if (name.startsWith('.') || name === 'node_modules' || live.has(name)) continue;
  rmSync(join(store, name), { recursive: true, force: true });
  unreachable += 1;
}
say(`${live.size} packages are reachable, ${unreachable} were not and are gone.`);

// ------------------------------------------------------------------- query compilers

// The compiler file names end in the engine they compile for, which is what both halves
// match on: the imports in dist, and the files in the package.
const REFERENCE = /@prisma\/client\/runtime\/query_compiler_[a-z]+_bg\.([a-z0-9]+)\./g;
const FILE = /^query_compiler_[a-z]+_bg\.([a-z0-9]+)\./;

const dist = join(root, 'dist');
const needed = new Set();
for (const file of walk(dist)) {
  for (const match of readFileSync(file, 'utf8').matchAll(REFERENCE)) needed.add(match[1]);
}
if (needed.size === 0) {
  die(
    `no query compiler is named anywhere under ${dist}. The generated client no longer ` +
      'imports one by name, so this cannot tell which engine the server loads. Read how ' +
      'the client resolves its compiler before pruning any of them.',
  );
}

const runtime = resolved(join(modules, '@prisma/client/runtime'));
if (!runtime) die(`no @prisma/client/runtime under ${modules}.`);
const compilers = readdirSync(runtime).filter((name) => FILE.test(name));
if (compilers.length === 0) die(`no query compiler under ${runtime}. The layout moved.`);

let dropped = 0;
let bytes = 0;
for (const name of compilers) {
  if (needed.has(FILE.exec(name)[1])) continue;
  const path = join(runtime, name);
  bytes += statSync(path).size;
  rmSync(path);
  dropped += 1;
}
if (dropped === 0) {
  die(
    `every query compiler under ${runtime} is one this build loads (${[...needed].join(', ')}). ` +
      'Either the package stopped shipping the others, or the client now names them all: ' +
      'find out which, then decide whether this step still has a job.',
  );
}
say(
  `kept the ${[...needed].sort().join(', ')} query compiler, dropped ${dropped} files ` +
    `(${Math.round(bytes / 1024 / 1024)} MB).`,
);
