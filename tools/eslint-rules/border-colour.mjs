import { split, text, utilities } from './class-lists.mjs';

/** The colours this app's tokens name, plus the keywords Tailwind answers for itself. */
const COLOURS =
  '(?:paper|surface-2|surface|ink-soft|ink-faint|ink|line-strong|brand-soft|brand|positive|' +
  'negative|gold|white|black|transparent|current|inherit|red-\\d+|\\[[^\\]\\s]*\\])';

/** `border-brand`, `border-t-negative`, `border-[var(--gold)]/40`. */
const ASKED = new RegExp(`^border(?:-[xytblrse])?-${COLOURS}(?:/\\d+)?$`);

/**
 * A border colour a source asks for is a border colour nothing paints.
 *
 * `index.css` closes with an unlayered `* { border-color: var(--line) }`. An unlayered
 * declaration beats every layered one whatever its specificity, and Tailwind puts its
 * utilities in `@layer utilities`, so every border-colour utility in this app is dead:
 * measured in Chromium against the built stylesheet, `border-brand`, `border-negative`,
 * `border-line-strong`, `border-transparent`, `border-current` and an arbitrary
 * `border-[var(--negative)]` all came back as `--line`. Eighty-one class lists asked for a
 * colour other than `--line` and got `--line`.
 *
 * So one of these is not a border that will be repainted later; it is a sentence about the
 * screen that is not true. The two borders a reader really depends on are drawn by a rule
 * that is not a utility, which `apps/web/src/test/borderColour.test.ts` holds against the
 * stylesheet.
 *
 * That file swept the sources for the utilities too, line by line, skipping a line that
 * opened with a comment. A sentence at the end of a line of code saying a chip must never
 * ask for `border-positive` turned the sweep red for naming it. A comment is not a node.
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
