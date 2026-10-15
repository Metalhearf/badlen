import { text } from './class-lists.mjs';

/**
 * The address a request is recorded under is read in one place.
 *
 * `x-forwarded-for` is a list a proxy appends to, so which entry of it is the client
 * depends on how many hops in front of this process are trusted, which is a judgement and
 * not a lookup. Two readings are two judgements to keep in step, and that is exactly how
 * the defect this guards against was born: the rate limiter's reading was corrected while
 * the sessions view kept its own first-hop one, so a reader signing in through a proxy saw
 * the proxy's address listed as their device. `trustedRequestIp` in common/throttling.ts is
 * the one answer, and a caller asks it for a whole request rather than naming the header.
 *
 * It was a walk of the sources in `apps/api/src/auth/session-ip.test.ts`, matching the
 * header between a single or a double quote. A second, first-hop reading added to
 * `auth.controller.ts` with backticks passed all nine of its cases. A quote is not part of
 * a string's value.
 */
export const trustedIp = {
  meta: {
    type: 'problem',
    docs: { description: 'the forwarded-for chain is read in one place' },
    schema: [
      {
        type: 'object',
        properties: {
          header: { type: 'string' },
          readers: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                file: { type: 'string' },
                why: { type: 'string', minLength: 21 },
              },
              required: ['file', 'why'],
              additionalProperties: false,
            },
          },
        },
        required: ['header', 'readers'],
        additionalProperties: false,
      },
    ],
    messages: {
      second:
        'this names `{{header}}`, which is a list whose client entry depends on how many ' +
        'hops are trusted. Ask `trustedRequestIp` for the request instead: two readings ' +
        'are two trust judgements, and they drift.',
      stale:
        'this file is declared a reader of `{{header}}` and never names it. Drop its entry ' +
        'from the `readers` option of badlen/trusted-ip.',
    },
  },
  create(context) {
    const { header, readers } = context.options[0] ?? {};
    const file = context.filename.replace(/\\/g, '/');
    const declared = readers.some((r) => file.endsWith(`/${r.file}`));
    let named = false;

    const check = (node) => {
      const value = text(node);
      if (typeof value !== 'string') return;
      // Exactly, and not case-insensitively: Node lowercases what it received, so
      // `headers['x-forwarded-for']` is a lookup while the `X-Forwarded-For` a test sends
      // or a docblock spells is not one.
      if (value !== header) return;
      named = true;
      if (!declared) context.report({ node, messageId: 'second', data: { header } });
    };

    return {
      Literal: (node) => {
        if (typeof node.value === 'string') check(node);
      },
      TemplateElement: check,
      'Program:exit'(node) {
        if (declared && !named) context.report({ node, messageId: 'stale', data: { header } });
      },
    };
  },
};
