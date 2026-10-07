import { describe, expect, it } from 'vitest';
import 'reflect-metadata';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { RequestMethod } from '@nestjs/common';
import { PublicApiController } from './public-api.controller';
import { SCOPES_KEY } from './scopes.decorator';

/**
 * What the MCP server claims about this API, held against the API.
 *
 * `packages/mcp` is a stdio bridge over the `/v1` surface and carries no test of its own,
 * so its claims are held from this end, the way its account-type list is held from
 * @badlen/shared. Three of them matter, and all three are the kind that rot in silence:
 * the route each tool calls, the scopes its README tells a reader to issue a key with, and
 * the tools its README lists.
 *
 * The scope list is the sharpest. A key issued short of one is accepted at creation and
 * answers 403 when the tool is called, so a README naming four scopes for a surface that
 * needs five sends readers to a failure with no cause attached. The set is derived here
 * from the routes the server really calls, and both places that spell it out, the README
 * and the server's own docblock, must match it.
 */

const MCP = join(__dirname, '..', '..', '..', '..', 'packages', 'mcp');
const SERVER = readFileSync(join(MCP, 'src', 'server.mjs'), 'utf8');
const README = readFileSync(join(MCP, 'README.md'), 'utf8');

/** Every route of the /v1 controller, with the scope it requires. */
function declared(): Map<string, string[]> {
  const base = Reflect.getMetadata('path', PublicApiController) as string;
  const prototype = PublicApiController.prototype as unknown as Record<string, () => unknown>;
  const out = new Map<string, string[]>();
  for (const handler of Object.getOwnPropertyNames(prototype)) {
    const method = Reflect.getMetadata('method', prototype[handler]) as RequestMethod | undefined;
    if (method === undefined) continue;
    const path = Reflect.getMetadata('path', prototype[handler]) as string;
    const joined = `/${[base, path === '/' ? '' : path].filter(Boolean).join('/')}`;
    out.set(`${RequestMethod[method]} ${anonymous(joined)}`, [
      ...((Reflect.getMetadata(SCOPES_KEY, prototype[handler]) as string[]) ?? []),
    ]);
  }
  return out;
}

/**
 * A path with its parameters made nameless. The server interpolates `${accountId}` where
 * the controller declares `:id`; both are the same route, and the name is each side's own
 * business.
 */
const anonymous = (path: string) => path.replace(/:[A-Za-z0-9_]+|\$\{[^}]+\}/g, ':param');

/** The calls the server makes, as `VERB /path`. */
function calls(): string[] {
  const found = [...SERVER.matchAll(/call\(\s*'(GET|POST|PUT|PATCH|DELETE)',\s*[`']([^`']+)[`']/g)];
  return [...new Set(found.map((m) => `${m[1]!} ${anonymous(m[2]!)}`))];
}

/** The tools the server registers, in the order it registers them. */
const tools = () => [...SERVER.matchAll(/server\.registerTool\(\s*'([a-z_]+)'/g)].map((m) => m[1]!);

/** Scope names spelled out inside backticks in a piece of prose. */
const scopesIn = (text: string) =>
  [...new Set([...text.matchAll(/`([a-z]+:(?:read|write))`/g)].map((m) => m[1]!))].sort();

const SPELLED = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'];

describe('the MCP server against the surface it bridges', () => {
  it('calls only routes the controller declares', () => {
    const routes = declared();
    expect(routes.size).toBeGreaterThan(10);
    const made = calls();
    expect(made.length).toBeGreaterThan(5);
    expect(made.filter((c) => !routes.has(c))).toEqual([]);
  });

  it('registers one tool per README bullet', () => {
    const listed = [
      ...(/^## Tools\n([\s\S]*?)(?=\n## |(?![\s\S]))/m.exec(README)?.[1] ?? '').matchAll(
        /^- `([a-z_]+)`/gm,
      ),
    ].map((m) => m[1]!);
    expect(listed.length).toBeGreaterThan(5);
    expect(listed.sort()).toEqual([...tools()].sort());
  });

  it('counts its tools the way the README says it does', () => {
    // "the scopes the eight tools below need": a word, in a file no compiler reads, that
    // a ninth tool would leave behind.
    const said = /the scopes the ([a-z]+) tools below need/.exec(README)?.[1];
    expect(said, 'the README no longer states how many tools there are').toBeDefined();
    expect(said).toBe(SPELLED[tools().length]);
  });

  it('asks for exactly the scopes its calls require', () => {
    // The set a key has to be issued with, derived rather than remembered.
    const routes = declared();
    const needed = [...new Set(calls().flatMap((c) => routes.get(c) ?? []))].sort();
    expect(needed.length).toBeGreaterThan(3);
    expect(scopesIn(README), 'packages/mcp/README.md').toEqual(needed);
    // The first block comment of the file, which is not at its first character: the
    // shebang comes before it.
    const docblock = /\/\*\*[\s\S]*?\*\//.exec(SERVER)?.[0] ?? '';
    expect(scopesIn(docblock), 'the docblock of packages/mcp/src/server.mjs').toEqual(needed);
  });

  it('points at the base URL its README announces', () => {
    const fallback = /BADLEN_URL \|\| '([^']+)'/.exec(SERVER)?.[1];
    expect(fallback).toBeDefined();
    expect(README).toContain(`\`${fallback}\``);
  });
});
