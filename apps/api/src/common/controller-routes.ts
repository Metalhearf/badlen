import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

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
    const source = readFileSync(file, 'utf8');
    const base = /@Controller\('([^']*)'\)/.exec(source)?.[1] ?? '';
    const verbs = /@(Get|Post|Put|Patch|Delete)\(\s*(?:'([^']*)')?\s*\)/g;
    for (const m of source.matchAll(verbs)) {
      const path = [base, m[2] ?? ''].filter(Boolean).join('/');
      routes.push(`${m[1]!.toUpperCase()} /${path}`);
    }
  }
  return routes;
}
