import { literals, split, text, utilities } from './class-lists.mjs';

/**
 * The three inks that say how something went, and only where they are painted outright: a
 * `hover:text-negative` on a plain control says what a pointer is over, not an outcome.
 */
const OUTCOME_INK = new Set(['text-positive', 'text-brand', 'text-negative']);

/** `role="alert"`, `role="status"`, or a live region declared by hand. */
const ANNOUNCES = new Set(['alert', 'status']);

/**
 * A message nobody hears is a message that does not exist.
 *
 * A screen reader does not notice a `<p>` that turns up under a form after a failed submit;
 * it reads what it is told to read, and it is told by `role="alert"` (interrupting, for a
 * refusal) or `role="status"` (polite, for an outcome that went well).
 *
 * Such a message has a recognisable shape: an element rendered only when something has
 * happened, coloured by how it went, and holding one piece of text. An amount painted red is
 * not caught, its text being a formatter call and not a sentence, which is the distinction
 * that keeps this quiet enough to stay read.
 *
 * Coloured text that is not an outcome is named in `exempt`, by file and by the sentence it
 * shows, with the reason written out. An exemption matching nothing is reported in turn, so
 * rewriting the element drops the exemption with it instead of carrying it along unseen.
 */
export const announceOutcomes = {
  meta: {
    type: 'problem',
    docs: { description: 'announce every message that says how something went' },
    schema: [
      {
        type: 'object',
        properties: {
          exempt: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                file: { type: 'string' },
                says: { type: 'string' },
                reason: { type: 'string', minLength: 21 },
              },
              required: ['file', 'says', 'reason'],
              additionalProperties: false,
            },
          },
        },
        additionalProperties: false,
      },
    ],
    messages: {
      silent:
        'this message says how something went and nothing announces it: give it ' +
        '`role="status"` when it went well, `role="alert"` when it did not.',
      stale:
        'the exemption for `{{says}}` in {{file}} matches {{hits}} elements. Rewrite it with ' +
        'the element, or drop it.',
    },
  },
  create(context) {
    const exemptions = (context.options[0]?.exempt ?? []).map((e) => ({ ...e, hits: 0 }));
    const file = context.filename.replace(/\\/g, '/');
    const mine = exemptions.filter((e) => file.endsWith(e.file));

    /** The one piece of text the element holds, as written: `t('a.b')` or a bare name. */
    const onlyText = (element) => {
      const children = element.children.filter(
        (c) => c.type !== 'JSXText' || c.value.trim() !== '',
      );
      if (children.length !== 1 || children[0].type !== 'JSXExpressionContainer') return null;
      return context.sourceCode.getText(children[0].expression);
    };

    const attributes = (element) => element.openingElement.attributes;

    const announced = (element) =>
      attributes(element).some((a) => {
        if (a.type !== 'JSXAttribute' || !a.name) return false;
        const name = a.name.name;
        if (name === 'aria-live') return true;
        if (name !== 'role' || !a.value) return false;
        return literals(a.value).some((l) => ANNOUNCES.has(text(l)));
      });

    const outcomeInk = (element) =>
      attributes(element).some(
        (a) =>
          a.type === 'JSXAttribute' &&
          a.name?.name === 'className' &&
          literals(a.value).some((l) =>
            utilities(text(l)).some((u) => {
              const { variants, base } = split(u);
              return !variants && OUTCOME_INK.has(base);
            }),
          ),
      );

    /** `null`, `undefined`, or a fragment holding nothing: an arm that draws no screen. */
    const draws = (arm) =>
      !(
        (arm.type === 'Literal' && arm.value === null) ||
        (arm.type === 'Identifier' && arm.name === 'undefined') ||
        (arm.type === 'JSXFragment' && arm.children.every((c) => c.type === 'JSXText'))
      );

    /**
     * Rendered only when something has happened: the right arm of `&&`, or the one arm of a
     * ternary whose other arm draws nothing. A ternary picking between two drawn things is
     * two states of one screen and not an outcome, which is the difference between a badge
     * that says a session is the current one and a sentence that says a save went through.
     */
    const conditional = (node) => {
      for (let child = node, up = node.parent; up; child = up, up = up.parent) {
        if (up.type === 'LogicalExpression' && up.operator === '&&' && up.right === child)
          return true;
        if (up.type === 'ConditionalExpression' && up.test !== child)
          return !draws(up.consequent === child ? up.alternate : up.consequent);
        if (up.type === 'JSXElement' || up.type === 'JSXFragment') return false;
        if (up.type === 'ArrowFunctionExpression' || up.type === 'FunctionDeclaration')
          return false;
      }
      return false;
    };

    return {
      JSXElement(node) {
        if (!outcomeInk(node) || announced(node) || !conditional(node)) return;
        const says = onlyText(node);
        if (says === null) return;
        const excused = mine.find((e) => e.says === says);
        if (excused) {
          excused.hits += 1;
          return;
        }
        context.report({ node: node.openingElement, messageId: 'silent' });
      },
      'Program:exit'(node) {
        for (const e of mine)
          if (e.hits !== 1)
            context.report({
              node,
              messageId: 'stale',
              data: { says: e.says, file: e.file, hits: e.hits },
            });
      },
    };
  },
};
