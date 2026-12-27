import type { AstroIntegration } from 'astro';
import { createHash } from 'node:crypto';
import { readdir, readFile, writeFile } from 'node:fs/promises';

// What Cloudflare reads of one `_headers` line.
const MAX_LINE = 2000;

/**
 * Adds the hash of every inline script the build wrote to the `script-src` of the
 * Content-Security-Policy in the built `_headers`, so the policy follows the pages without
 * `'unsafe-inline'`. A missing policy or an overlong line fails the build.
 */
export function cspHashes(): AstroIntegration {
  return {
    name: 'badlen:csp-hashes',
    hooks: {
      'astro:build:done': async ({ dir, logger }) => {
        const hashes = new Set<string>();
        for (const file of await readdir(dir, { recursive: true })) {
          if (!file.endsWith('.html')) continue;
          const html = await readFile(new URL(file, dir), 'utf8');
          // HTML names take any case, and an end tag may carry spaces or attributes.
          const scripts = html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script(?:[\s/][^>]*)?>/gi);
          for (const [, attrs, body] of scripts) {
            if (/\bsrc=/i.test(attrs!)) continue;
            const type = /\btype="?([^"\s>]+)/i.exec(attrs!)?.[1]?.toLowerCase();
            if (type && type !== 'module' && type !== 'text/javascript') continue;
            hashes.add(`'sha256-${createHash('sha256').update(body!).digest('base64')}'`);
          }
        }

        const headersFile = new URL('./_headers', dir);
        const headers = await readFile(headersFile, 'utf8');
        const policy = /^(\s*Content-Security-Policy:.*\bscript-src [^;]*)(.*)$/m.exec(headers);
        if (!policy)
          throw new Error('_headers carries no Content-Security-Policy with a script-src.');
        const line = `${policy[1]} ${[...hashes].sort().join(' ')}${policy[2]}`;
        if (line.length > MAX_LINE) {
          throw new Error(
            `The Content-Security-Policy line is ${line.length} characters, over ${MAX_LINE}.`,
          );
        }
        await writeFile(headersFile, headers.replace(policy[0], line));
        logger.info(`${hashes.size} inline script hashes added to the Content-Security-Policy`);
      },
    },
  };
}
