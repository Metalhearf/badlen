/** The Prisma writes a stored point can be made out of date by. */
const WRITES = new Set([
  'create',
  'createAll',
  'createAndCount',
  'updateFirst',
  'updateAll',
  'updateAndCount',
  'upsert',
  'deleteFirst',
  'deleteAll',
  'deleteAndCount',
]);

/** `Account` out of `db.orm.public.Account.where(…).select(…)`, or nothing off any other chain. */
function modelOf(node) {
  let part = node;
  while (part) {
    if (part.type === 'CallExpression') part = part.callee;
    else if (part.type === 'MemberExpression' && !part.computed) {
      const namespace = part.object;
      const orm = namespace.type === 'MemberExpression' ? namespace.object : null;
      if (orm?.type === 'MemberExpression' && !orm.computed && orm.property.name === 'orm')
        return part.property.name;
      part = part.object;
    } else return null;
  }
  return null;
}

/** The decorators that open a door a reader changes something through. */
const WRITE_ROUTES = new Set(['Post', 'Patch', 'Put', 'Delete']);

/** `this.snapshots.runForUser` read back off the tree, or nothing when it is computed. */
function calleeName(node) {
  const parts = [];
  let part = node;
  while (part?.type === 'MemberExpression' && !part.computed) {
    if (part.property.type !== 'Identifier') return null;
    parts.unshift(part.property.name);
    part = part.object;
  }
  if (part?.type === 'ThisExpression') parts.unshift('this');
  else if (part?.type === 'Identifier') parts.unshift(part.name);
  else return null;
  return parts.join('.');
}

/**
 * A write that moves the figure takes a point of the curve before it answers.
 *
 * Miss it and the two halves of one screen disagree: the header climbs, the chart stays on
 * the figure from before the click, and the pill whose only job is to say how much was
 * gained says +0,00 EUR beside it. That was the refresh button on a stale quote, and the
 * restore had the same hole.
 *
 * Two questions, because a door escapes the rule in two ways. A file that writes one of the
 * tables a point is computed from has to be declared in `writers`, with what takes the
 * point behind it, so a service added tomorrow cannot arrive unnoticed. And a write route
 * of a `controllers` file has to call the point-taker itself, or be named in `exempt` with
 * what makes it right not to.
 *
 * This was a vitest file reading the controllers as text, asking whether the string
 * `this.snapshots.` appeared under each route. Commenting the call out leaves the string
 * where it is: the 1 914 tests of this API stayed green with `POST /accounts` no longer
 * taking a point. A commented call is not a node, which is why this moved here.
 *
 * What a linter cannot see is a declared entry whose file was deleted, nothing being linted
 * then. The half that matters stands either way: an undeclared writer is reported on sight.
 */
export const takeThePoint = {
  meta: {
    type: 'problem',
    docs: { description: 'a write route that moves a reader figure takes a point of the curve' },
    schema: [
      {
        type: 'object',
        properties: {
          tables: { type: 'array', items: { type: 'string' }, minItems: 1 },
          taker: { type: 'string' },
          controllers: { type: 'array', items: { type: 'string' } },
          writers: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                file: { type: 'string' },
                takes: { type: 'string', minLength: 21 },
              },
              required: ['file', 'takes'],
              additionalProperties: false,
            },
          },
          exempt: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                file: { type: 'string' },
                route: { type: 'string' },
                reason: { type: 'string', minLength: 21 },
              },
              required: ['file', 'route', 'reason'],
              additionalProperties: false,
            },
          },
        },
        required: ['tables', 'taker'],
        additionalProperties: false,
      },
    ],
    messages: {
      undeclared:
        'this writes `{{table}}`, which a stored point is made of, and nothing says what ' +
        'takes the point behind it. Name this file in the `writers` option of ' +
        'badlen/take-the-point, with the route that takes it.',
      silent:
        '`{{route}}` writes and answers without taking a point: the header moves and the ' +
        'curve stays where it was. Call `{{taker}}`, or name the route in `exempt` with ' +
        'what makes it right not to.',
      staleWriter:
        'this file is declared a writer of the tables a point is made of, and it writes ' +
        'none of them. Drop its entry from `writers`.',
      staleExemption:
        'the exemption for `{{route}}` names no write route of this file. Rewrite it with ' +
        'the route, or drop it.',
    },
  },
  create(context) {
    const options = context.options[0] ?? {};
    const tables = new Set(options.tables);
    const taker = options.taker;
    const file = context.filename.replace(/\\/g, '/');
    const under = (declared) => file.endsWith(`/${declared}`);

    const writer = (options.writers ?? []).some((w) => under(w.file));
    const controller = (options.controllers ?? []).some(under);
    const exemptions = (options.exempt ?? [])
      .filter((e) => under(e.file))
      .map((e) => ({ ...e, hits: 0 }));

    /**
     * `this.db.orm.public.Account.create(…)` and `tx.orm.public.Holding.where(…).deleteAll()`
     * both read as writes: the chain is walked back to the model the client's `orm` names.
     */
    const writtenTable = (node) => {
      const callee = node.callee;
      if (callee.type !== 'MemberExpression' || callee.computed) return null;
      if (!WRITES.has(callee.property.name)) return null;
      const model = modelOf(callee.object);
      return model && tables.has(model) ? model : null;
    };

    /** The verb a method is reached by, or nothing when it is not a door at all. */
    const routeVerb = (node) => {
      for (const decorator of node.decorators ?? []) {
        const call = decorator.expression;
        const name = call.type === 'CallExpression' ? call.callee.name : call.name;
        if (WRITE_ROUTES.has(name)) return name;
      }
      return null;
    };

    let wrote = false;
    /** The write route being read, while its body is walked. */
    const open = [];

    return {
      CallExpression(node) {
        if (writtenTable(node)) {
          wrote = true;
          if (!writer)
            context.report({
              node,
              messageId: 'undeclared',
              data: { table: writtenTable(node) },
            });
        }
        if (open.length && calleeName(node.callee)?.startsWith(`${taker}.`))
          open[open.length - 1].takes = true;
      },
      MethodDefinition(node) {
        if (controller && routeVerb(node) && node.key.type === 'Identifier')
          open.push({ node, route: node.key.name, takes: false });
      },
      'MethodDefinition:exit'(node) {
        if (open[open.length - 1]?.node !== node) return;
        const { route, takes } = open.pop();
        const exemption = exemptions.find((e) => e.route === route);
        if (exemption) {
          exemption.hits += 1;
          return;
        }
        if (!takes) context.report({ node: node.key, messageId: 'silent', data: { route, taker } });
      },
      'Program:exit'(node) {
        if (writer && !wrote) context.report({ node, messageId: 'staleWriter' });
        for (const exemption of exemptions)
          if (exemption.hits === 0)
            context.report({
              node,
              messageId: 'staleExemption',
              data: { route: exemption.route },
            });
      },
    };
  },
};
