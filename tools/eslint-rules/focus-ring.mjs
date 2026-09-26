import { literals, split, text, utilities } from './class-lists.mjs';

/**
 * Where a keyboard is, drawn on screen.
 *
 * WCAG 2.4.7 asks for a visible focus indicator, and `tools/keyboard.mjs` is what measures
 * it on a running instance. What a linter can see is the source-level shape of the repair.
 *
 * A field asking for its ring with `focus:border-brand focus:outline-none` gets the worst of
 * both halves: the border-colour utility never applies, beaten by the unlayered rules in
 * `index.css`, while `outline-none` does and removes the browser's own ring. So no class list
 * asks for a focus ring with a border colour, none removes the outline on focus, and an
 * element that removes it unconditionally has to draw one back on `focus-visible`, in the
 * same class list.
 */
export const focusRing = {
  meta: {
    type: 'problem',
    docs: { description: 'draw the focus ring as an outline, and never leave it removed' },
    schema: [],
    messages: {
      border:
        '`{{utility}}` asks for the focus ring with a border colour, which the unlayered ' +
        'rules of index.css beat. The ring is an outline.',
      removedOnFocus:
        '`{{utility}}` removes the browser ring exactly where it is needed. Leave it, or ' +
        'remove it unconditionally and draw one back on `focus-visible:`.',
      unreplaced:
        'this class list removes the outline and draws nothing back: an element spending ' +
        '`outline-none` owes itself a `focus-visible:` ring in the same list.',
    },
  },
  create(context) {
    const flag = (node) => {
      for (const utility of utilities(text(node))) {
        const { variants, base } = split(utility);
        if (variants === 'focus:' && base.startsWith('border-'))
          context.report({ node, messageId: 'border', data: { utility } });
        if (variants === 'focus:' && base === 'outline-none')
          context.report({ node, messageId: 'removedOnFocus', data: { utility } });
      }
    };
    return {
      Literal: (node) => {
        if (typeof node.value === 'string') flag(node);
      },
      TemplateElement: flag,
      /**
       * The replacement is a property of the whole list rather than of one utility, so it is
       * read off the attribute: `clsx` arms and template holes are all one class list.
       */
      'JSXAttribute[name.name="className"]': (node) => {
        const parts = literals(node.value).map(text);
        const bare = parts.some((p) =>
          utilities(p).some((u) => {
            const { variants, base } = split(u);
            return !variants && base === 'outline-none';
          }),
        );
        if (!bare) return;
        if (!parts.some((p) => p.includes('focus-visible:')))
          context.report({ node, messageId: 'unreplaced' });
      },
    };
  },
};
