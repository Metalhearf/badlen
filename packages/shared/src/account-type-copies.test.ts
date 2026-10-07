import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ACCOUNT_TYPES } from './domain.js';

/**
 * ACCOUNT_TYPES is copied three times outside this package: the Prisma comment on
 * `Account.type`, the list in docs/architecture.md, and the MCP server's own enum.
 *
 * A copy that falls behind costs differently depending on which one it is. The first two
 * are prose and cost a reader their bearings; the third is a `z.enum`, so an omission
 * refuses the missing type at the tool boundary while the same body posted to
 * POST /v1/accounts by hand goes through, since that route validates against
 * ACCOUNT_TYPES itself.
 *
 * Nothing else can catch the first two: Prisma and prettier accept any comment, and a
 * markdown list has no type. So the three copies are held here, next to the list they
 * claim to be copies of, and each case fails in both directions: a value added to
 * ACCOUNT_TYPES and not to a copy, and a copy that keeps a value the list has dropped.
 *
 * The MCP copy is now held twice. This file reads it as text; packages/mcp's own suite
 * starts the server and reads the enum off the schema it publishes, which is the form a
 * client actually meets.
 */

const REPO = join(import.meta.dirname, '..', '..', '..');
const read = (...parts: string[]) => readFileSync(join(REPO, ...parts), 'utf8');

/** The names quoted in a prose run like "checking, savings, ..., other", in order. */
function quotedNames(prose: string): string[] {
  return prose
    .replace(/\s+/g, ' ')
    .split(/[,)]/)
    .map((part) => part.trim())
    .filter((part) => /^[a-z_]+$/.test(part));
}

describe('the copies of ACCOUNT_TYPES elsewhere in the repo', () => {
  it('is eleven values, real_estate, loan and object among them', () => {
    // Spelled out rather than derived: a test that reads the list to check the list
    // stays green whatever the three copies say.
    expect([...ACCOUNT_TYPES]).toEqual([
      'checking',
      'savings',
      'cto',
      'pea',
      'av',
      'crypto_wallet',
      'crowdlending',
      'real_estate',
      'loan',
      'object',
      'other',
    ]);
  });

  it('names all eleven in the Prisma comment on Account.type', () => {
    const schema = read('apps', 'api', 'prisma', 'schema.prisma');
    const block = /\/\/ AccountType, the eleven values[\s\S]*?\n\s*type\s+String/.exec(schema);
    expect(block, 'the AccountType comment moved or was reworded').not.toBeNull();
    const listed = quotedNames(
      /packages\/shared: ([\s\S]*?)\./.exec(block![0].replace(/^\s*\/\/ ?/gm, ''))![1]!,
    );
    expect(listed).toEqual([...ACCOUNT_TYPES]);
  });

  it('names all eleven in the account paragraph of docs/architecture.md', () => {
    const doc = read('docs', 'architecture.md');
    const paragraph = /\*\*Account\*\*: a financial account with a `type` \(([\s\S]*?)\)/.exec(doc);
    expect(paragraph, 'the Account bullet moved or was reworded').not.toBeNull();
    expect(quotedNames(paragraph![1]!)).toEqual([...ACCOUNT_TYPES]);
  });

  it('offers all eleven to the MCP create_account tool, which is a z.enum', () => {
    const server = read('packages', 'mcp', 'src', 'server.mjs');
    const literal = /const ACCOUNT_TYPES = \[([\s\S]*?)\]/.exec(server);
    expect(literal, 'the MCP copy moved or was renamed').not.toBeNull();
    const listed = [...literal![1]!.matchAll(/'([a-z_]+)'/g)].map((m) => m[1]!);
    expect(listed).toEqual([...ACCOUNT_TYPES]);
    // And it really is what the tool validates against, which is why this copy is a
    // refusal rather than a stale sentence.
    expect(server).toContain('type: z.enum(ACCOUNT_TYPES)');
  });
});
