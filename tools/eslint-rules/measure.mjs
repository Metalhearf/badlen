import { split, text, utilities } from './class-lists.mjs';

/** The three classes `index.css` declares, each with the width it argues for there. */
const DECLARED = new Set(['measure', 'measure-line', 'measure-note']);

/**
 * A ceiling spelled on a component is a ceiling nobody can argue with.
 *
 * How wide a block of text is allowed to get is one decision, taken three times in
 * `index.css` by what the block IS, and argued in the comment above each rule. A component
 * writing its own cannot follow that argument and cannot be found from it either.
 *
 * Two shapes count as writing one: Tailwind's `max-w-prose`, and a `max-width` given in
 * `ch`, which is a count of characters and so a statement about reading. A `max-w-` in
 * `rem`, `px` or a Tailwind step is not one: it bounds a field, a tooltip or a centred
 * column, which is layout and belongs where the layout is.
 *
 * The other half is the spelling of the three. `measure-wide` is not a class, it is a
 * paragraph with no ceiling at all, and nothing but this says so.
 *
 * It was a scan of `src/` in `apps/web/src/test/measure.test.ts`, which asked for the hit
 * and a `className=` on one line. Prettier wraps a long class list onto the next line, and
 * an undeclared `measure-wide` on a wrapped list left all three cases green.
 */
export const measure = {
  meta: {
    type: 'problem',
    docs: { description: 'the reading measure is declared in index.css and nowhere else' },
    schema: [],
    messages: {
      copied:
        '`{{utility}}` sets how wide a block of text may get, which index.css decides in ' +
        'three classes, each with its argument. Use `measure`, `measure-line` or ' +
        '`measure-note`.',
      unknown:
        '`{{utility}}` is not one of the three measures index.css declares, so it draws ' +
        'nothing and the block runs the full width of whatever holds it.',
    },
  },
  create(context) {
    const check = (node) => {
      for (const utility of utilities(text(node))) {
        const { base } = split(utility);
        if (/^max-w-(?:prose|\[[\d.]+ch\])$/.test(base))
          context.report({ node, messageId: 'copied', data: { utility } });
        else if (/^measure(?:-[a-z]+)*$/.test(base) && !DECLARED.has(base))
          context.report({ node, messageId: 'unknown', data: { utility } });
      }
    };

    return {
      Literal: (node) => {
        if (typeof node.value === 'string') check(node);
      },
      TemplateElement: check,
    };
  },
};
