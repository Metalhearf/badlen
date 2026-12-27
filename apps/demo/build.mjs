// `pnpm build:demo`: the in-browser demonstration in dist/, ready for a static host. The app
// built with VITE_STATIC_DEMO, the API bundled for a worker of the page, PGlite's own files.
import { execFileSync } from 'node:child_process';
import {
  copyFileSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = join(HERE, '..', '..');
const API = join(REPO, 'apps', 'api');
const OUT = join(HERE, 'dist');
const SHIMS = join(HERE, 'src', 'shims');
const require = createRequire(import.meta.url);
const UNENV = join(dirname(require.resolve('unenv/package.json')), 'dist', 'runtime', 'node');
const PGLITE = join(dirname(require.resolve('@electric-sql/pglite')), '..', 'dist');

// Cloudflare's static assets, free plan: 20,000 files, 25 MiB each.
const MAX_FILES = 20_000;
const MAX_FILE_BYTES = 25 * 1024 * 1024;

const pnpm = (...args) =>
  execFileSync('pnpm', args, {
    cwd: REPO,
    stdio: 'inherit',
    env: { ...process.env, VITE_STATIC_DEMO: '1' },
  });
pnpm('--filter', '@badlen/shared', 'build');
pnpm('--filter', '@badlen/api', 'build');
pnpm('--filter', '@badlen/web', 'exec', 'vite', 'build', '--outDir', OUT, '--emptyOutDir');

// What a browser has no use for, or cannot run: a native hash, a mail transport, the
// network, a file system. Each new one is a line here (apps/demo/README.md).
const STUB = {
  argon2: 'argon2.cjs',
  nodemailer: 'offline.cjs',
  'yahoo-finance2': 'offline.cjs',
  pdfkit: 'offline.cjs',
  // Its Emscripten glue calls new Function, which the demo's CSP forbids.
  wawoff2: 'offline.cjs',
  pg: 'pg.cjs',
  express: 'empty.cjs',
  '@nestjs/platform-express': 'empty.cjs',
  '@nestjs/microservices': 'empty.cjs',
  '@nestjs/microservices/microservices-module.js': 'empty.cjs',
  '@nestjs/websockets': 'empty.cjs',
  '@nestjs/websockets/socket-module.js': 'empty.cjs',
};
// unenv leaves these half done; ours wrap it, so their own imports must reach the real one.
const OWN = {
  crypto: 'crypto.mjs',
  net: 'net.mjs',
  util: 'util.mjs',
  'util/types': 'util-types.mjs',
};
const BUILTINS = new Set(
  readdirSync(UNENV)
    .filter((f) => f.endsWith('.mjs'))
    .map((f) => f.slice(0, -4)),
);
const MIGRATIONS = join(API, 'migrations', 'app');

// Names what a stored database was made by: any commit can change the schema or the seed.
const BUILD = (() => {
  try {
    return execFileSync('git', ['rev-parse', 'HEAD'], { cwd: REPO, encoding: 'utf8' }).trim();
  } catch {
    return String(Date.now());
  }
})();

// Copied before the worker is bundled: the loading screen's total is these files' own sizes
// whenever the host does not announce them.
mkdirSync(join(OUT, 'demo-api'), { recursive: true });
const ASSET_BYTES = {};
for (const file of ['pglite.wasm', 'initdb.wasm', 'pglite.data']) {
  copyFileSync(join(PGLITE, file), join(OUT, 'demo-api', file));
  ASSET_BYTES[file] = statSync(join(PGLITE, file)).size;
}

await build({
  entryPoints: [join(HERE, 'src', 'worker.mjs')],
  outfile: join(OUT, 'demo-api', 'worker.js'),
  bundle: true,
  format: 'esm',
  platform: 'browser',
  target: 'es2022',
  minify: true,
  keepNames: true,
  // The API's own dependencies, Nest's among them, resolve from where the API installed them.
  nodePaths: [join(API, 'node_modules')],
  define: {
    global: 'globalThis',
    __filename: '"/worker.js"',
    __dirname: '"/"',
    'require.resolve': 'String',
    DEMO_ASSET_BYTES: JSON.stringify(ASSET_BYTES),
    DEMO_BUILD: JSON.stringify(BUILD),
  },
  inject: [join(SHIMS, 'globals.mjs')],
  logLevel: 'warning',
  plugins: [
    {
      name: 'badlen-demo',
      setup(b) {
        // Every operation of every migration the repository carries, so a new one reaches the
        // demonstration unasked. Each step is one statement and its parameters.
        b.onResolve({ filter: /^virtual:migrations$/ }, () => ({
          path: 'migrations',
          namespace: 'virtual',
        }));
        b.onLoad({ filter: /.*/, namespace: 'virtual' }, () => ({
          contents: `export const migrations = ${JSON.stringify(
            readdirSync(MIGRATIONS, { withFileTypes: true })
              .filter((d) => d.isDirectory() && d.name !== 'refs')
              .map((d) => d.name)
              .sort()
              .flatMap((d) =>
                JSON.parse(readFileSync(join(MIGRATIONS, d, 'ops.json'), 'utf8')).flatMap(
                  (operation) => operation.execute,
                ),
              ),
          )};`,
          loader: 'js',
        }));
        b.onResolve({ filter: /.*/ }, ({ path, kind, importer }) => {
          if (STUB[path]) return { path: join(SHIMS, STUB[path]) };
          const name = path.replace(/^node:/, '');
          if (name === 'stream' && kind === 'require-call')
            return { path: join(SHIMS, 'stream.cjs') };
          if (OWN[name] && !importer.startsWith(SHIMS)) return { path: join(SHIMS, OWN[name]) };
          if (path.startsWith('unenv/node/')) return { path: join(UNENV, `${path.slice(11)}.mjs`) };
          const [root, sub] = name.split('/');
          if (BUILTINS.has(root))
            return { path: join(UNENV, sub ? `${root}/${sub}.mjs` : `${root}.mjs`) };
        });
      },
    },
  ],
});
copyFileSync(join(HERE, '_headers'), join(OUT, '_headers'));

// Every address of the app answers with this one page, so each one names the root as canonical
// rather than count as a duplicate. The self-hosted app's own index.html stays as it is.
const DEMO_ORIGIN = 'https://demo.badlen.fr/';
const INDEX = join(OUT, 'index.html');
const swap = (html, from, to) => {
  if (!html.includes(from)) throw new Error(`demo index.html lost ${from.slice(0, 40)}`);
  return html.replace(from, () => to);
};
let index = readFileSync(INDEX, 'utf8');
index = swap(
  index,
  '<title>Badlen · Gestion de patrimoine</title>',
  `<title>Démo de Badlen : gestionnaire de patrimoine auto-hébergé</title>\n    <link rel="canonical" href="${DEMO_ORIGIN}" />`,
);
index = index.replace(
  /(name="description"\s+content=")[^"]*"/,
  '$1Essayez Badlen dans votre navigateur, sur un compte de démonstration : comptes, ' +
    'investissements, budget et projections d’un gestionnaire de patrimoine auto-hébergé. ' +
    'Rien ne quitte l’onglet."',
);
writeFileSync(INDEX, index);
writeFileSync(
  join(OUT, 'robots.txt'),
  `# The demonstration is open to being found; the project and its documentation are at\n` +
    `# https://badlen.fr/\n` +
    `User-agent: *\n` +
    `Allow: /\n`,
);

const files = readdirSync(OUT, { recursive: true })
  .map((f) => join(OUT, f))
  .filter((f) => statSync(f).isFile());
const tooBig = files.filter((f) => statSync(f).size > MAX_FILE_BYTES);
if (files.length > MAX_FILES || tooBig.length) {
  console.error(
    `dist/ breaks Cloudflare's limits: ${files.length} files (at most ${MAX_FILES}),` +
      ` over 25 MiB: ${tooBig.join(', ') || 'none'}`,
  );
  process.exit(1);
}
const largest = Math.max(...files.map((f) => statSync(f).size));
console.log(
  `demo built in ${OUT}: ${files.length} files, the largest ${(largest / 2 ** 20).toFixed(1)} MiB`,
);
