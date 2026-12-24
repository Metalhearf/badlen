/**
 * Takes out of the runtime closure the packages `pnpm deploy --prod` leaves behind with
 * no way to load them, and refuses to be quiet about it.
 *
 * Deleting files out of somebody else's package is the kind of cleanup that rots: a list
 * of names typed into a Dockerfile keeps matching nothing the day the names move, the
 * image grows back and nobody is told. So no name is typed in here. What is kept is
 * derived from what the build itself produced, and the script exits non-zero when that
 * derivation comes up empty, which is the only way a pruning step can be trusted a year
 * from now.
 *
 * The production closure is laid out with every package in `node_modules/.pnpm/<id>` and
 * reached only through symlinks, so what a server can `require` is precisely what the
 * links lead to. An optional peer is enough to pull a whole subtree into that directory
 * without anything linking to it, so it ships with no way to load it. This walks the
 * links and deletes what they never reach.
 *
 * Usage: node tools/prune-runtime-image.mjs <deployed root>
 */
import { readdirSync, realpathSync, rmSync, statSync } from 'node:fs';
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
