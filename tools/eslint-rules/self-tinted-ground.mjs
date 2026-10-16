import { split, text, utilities } from './class-lists.mjs';

/** The four tokens this app writes words in besides the inks. */
const ACCENTS = ['brand', 'positive', 'negative', 'gold'];

/**
 * The ground under a word is never a tint of that word.
 *
 * A wash made of the ink it carries moves both of them together: whatever the palette, the
 * ground is the ink lightened, and the pair sits at the same low ratio in all twenty-four
 * appearances. The share cannot be tuned out of it either, the strongest one that still
 * passes being invisible against the card, which is measured in
 * `apps/web/src/test/selfTintedGrounds.test.ts`. The repair is a neutral ground, never a
 * smaller share.
 *
 * One class list is the unit, not one file: a pill that washes itself carries its `bg-` and
 * its `text-` in the same quotes, and a file legally holds the two in two components.
 *
 * That file read the class lists out of the sources with a regular expression over quoted
 * runs, and the run could hold no newline. A class list written across two lines of a
 * template literal, which is how this app writes the long ones, was in none of the five
 * hundred it counted.
 */
export const selfTintedGround = {
  meta: {
    type: 'problem',
    docs: { description: 'no word is written on a tint of its own colour' },
    schema: [],
    messages: {
      washed:
        '`{{wash}}` is a tint of the colour `{{ink}}` writes with, so the two move ' +
        'together and the pair holds the same low ratio in every appearance. No share ' +
        'repairs it: give the ground a neutral `bg-surface-2`.',
    },
  },
  create(context) {
    const check = (node) => {
      const bases = utilities(text(node)).map((u) => split(u).base);
      for (const accent of ACCENTS) {
        const wash = bases.find((b) => b.startsWith(`bg-${accent}/`));
        const ink = bases.includes(`text-${accent}`) ? `text-${accent}` : null;
        if (wash && ink) context.report({ node, messageId: 'washed', data: { wash, ink } });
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
