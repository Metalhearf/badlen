// `vite preview` ignores _headers; the demo's host applies it, so CI serves it the same way
// and a script, `eval` or origin the CSP forbids fails the boot there rather than online.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HEADERS = join(dirname(fileURLToPath(import.meta.url)), '_headers');

function everywhere() {
  const block = readFileSync(HEADERS, 'utf8')
    .split(/\n(?=\S)/)
    .find((b) => b.startsWith('/*'));
  return block
    .split('\n')
    .slice(1)
    .map((l) => l.trim().match(/^([\w-]+):\s*(.+)$/))
    .filter(Boolean)
    .map(([, k, v]) => [k, v]);
}

export default {
  plugins: [
    {
      name: 'demo-headers',
      configurePreviewServer(server) {
        const headers = everywhere();
        server.middlewares.use((_req, res, next) => {
          for (const [k, v] of headers) res.setHeader(k, v);
          next();
        });
      },
    },
  ],
};
