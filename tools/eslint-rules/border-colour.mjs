import { split, text, utilities } from './class-lists.mjs';

/** The colours this app's tokens name, plus the keywords Tailwind answers for itself. */
const COLOURS =
  '(?:paper|surface-2|surface|ink-soft|ink-faint|ink|line-strong|brand-soft|brand|positive|' +
  'negative|gold|white|black|transparent|current|inherit|red-\\d+|\\[[^\\]\\s]*\\])';

/** `border-brand`, `border-t-negative`, `border-[var(--gold)]/40`. */
const ASKED = new RegExp(`^border(?:-[xytblrse])?-${COLOURS}(?:/\\d+)?$`);

/**
 * A border colour a source asks for is a border colour nothing paints: `index.css` ends
 * with an unlayered `* { border-color: var(--line) }`, which beats every layered utility.
 * Measured in Chromium: `border-brand`, `border-negative` and the rest all came back as
 * `--line`. The two borders that matter are drawn by a rule of their own
 * (`apps/web/src/test/borderColour.test.ts`). A rule over nodes, so a comment naming a
 * utility is not a hit.
 */
export const borderColour = {
  meta: {
    type: 'problem',
    docs: { description: 'no class list asks for a border colour the stylesheet overrules' },
    schema: [],
    messages: {
      dead:
        '`{{utility}}` paints nothing: the unlayered `*` rule at the end of index.css gives ' +
        'every border in the app `--line`, whatever a utility asks for. Draw the border ' +
        'from a rule of its own, or drop the colour.',
    },
  },
  create(context) {
    const check = (node) => {
      for (const utility of utilities(text(node))) {
        const { base } = split(utility);
        if (ASKED.test(base)) context.report({ node, messageId: 'dead', data: { utility } });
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
