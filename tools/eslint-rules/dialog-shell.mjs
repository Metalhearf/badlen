import { literals, text } from './class-lists.mjs';

/**
 * The backdrop a dialog stands on is written once, in `DialogShell`, and never again.
 *
 * Ten dialogs each carried their own copy of `fixed inset-0 grid place-items-center`, and
 * all ten copies were missing the same thing: a window that scrolls. `position: fixed`
 * leaves the page behind nothing to scroll either, so a panel taller than the window had
 * its ends outside it with no gesture of any kind to bring them back -- which is how the
 * entry form, 784px tall, came to hold its Save button at 775px on a laptop screen, enabled
 * and unclickable.
 *
 * One copy was fine (`PropertyEditDialog` capped itself at `90vh`), which is the shape of
 * the problem: a rule repeated by hand is a rule the eleventh dialog will not know about.
 * So the shell is a component, and what is linted is that nobody writes a second one. A
 * full-window box that isCentred what it holds IS a modal backdrop whatever it is called.
 *
 * `DialogShell` itself does not match: it scrolls the backdrop and isCentred on an inner box
 * of `min-h-full`, which is the one arrangement where a panel taller than the window stays
 * whole. That is a property of the fix rather than an exemption, and a copy of the old
 * arrangement anywhere would be reported here even in that file.
 */
export const dialogShell = {
  meta: {
    type: 'problem',
    docs: { description: 'modal backdrops come from DialogShell and are not written again' },
    schema: [],
    messages: {
      handRolled:
        'this is a modal backdrop written by hand: it covers the window and isCentred what ' +
        'it holds. Use `DialogShell`, which also scrolls, so a panel taller than the ' +
        'window keeps its controls reachable.',
    },
  },
  create(context) {
    const isCentred = (classes) =>
      classes.includes('place-items-center') ||
      (classes.includes('items-center') && classes.includes('justify-center'));

    return {
      JSXAttribute(node) {
        if (node.name?.name !== 'className') return;
        for (const literal of literals(node.value)) {
          const classes = text(literal).split(/\s+/);
          if (!classes.includes('fixed') || !classes.includes('inset-0')) continue;
          if (!isCentred(classes)) continue;
          context.report({ node, messageId: 'handRolled' });
          return;
        }
      },
    };
  },
};
