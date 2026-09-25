import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * The two throwaway-database tools refuse to touch the databases someone is running,
 * and they name them. A name is only a guard while it is the name Docker really gives
 * the container: `badlen-db-dev` was pinned as a `container_name` until c52f7455 took
 * every `container_name` out, after which the guard listed a container that has not
 * existed since and refused nothing.
 *
 * So the names are not read from the tools and compared to a literal here; they are
 * derived from the compose files, which is where the truth moves.
 */
const ROOT = join(__dirname, '..', '..', '..', '..');

/** What compose calls the database container of a stack: `<project>-<service>-1`. */
function dbContainerName(composeFile: string): string {
  const source = readFileSync(join(ROOT, composeFile), 'utf8');
  const project = source.match(/^name: (\S+)$/m)?.[1];
  expect(project, `${composeFile} declares no compose project name`).toBeTruthy();
  // The first service whose image is postgres, read from the two lines that say so.
  const service = source.match(/^ {2}(\S+):\n {4}image: postgres/m)?.[1];
  expect(service, `${composeFile} declares no postgres service`).toBeTruthy();
  return `${project}-${service}-1`;
}

function guardedNames(tool: string): string[] {
  const source = readFileSync(join(ROOT, 'tools', tool), 'utf8');
  const literal = source.match(/const FORBIDDEN_NAMES = new Set\(\[([^\]]*)\]\)/)?.[1];
  expect(literal, `${tool} has no FORBIDDEN_NAMES set`).toBeTruthy();
  return [...literal!.matchAll(/'([^']+)'/g)].map((m) => m[1]!);
}

describe('the databases a throwaway tool must not touch', () => {
  const expected = ['docker-compose.dev.yml', 'docker-compose.yml'].map(dbContainerName);

  it.each(['live-suites.mjs', 'ghost-fixtures.mjs'])('is named as compose names it in %s', (t) => {
    const guarded = guardedNames(t);
    for (const name of expected) expect(guarded).toContain(name);
  });

  it('guards a name each stack would really answer to', () => {
    expect(expected).toEqual(['badlen-dev-db-1', 'badlen-db-1']);
  });
});
