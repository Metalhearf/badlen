import { literals, text } from './class-lists.mjs';

/**
 * A dialog is a native `<dialog>`, usually through `DialogShell`: shown with `showModal`, it
 * keeps `Tab` inside and the page behind inert, which a `div` calling itself a dialog only
 * promises. `apps/web/src/test/dialogFocus.test.tsx` holds what the shell adds on top.
 *
 * The name is checked in the same pass: an unnamed dialog is announced as a group.
 */
export const dialogKeyboard = {
  meta: {
    type: 'problem',
    docs: { description: 'dialogs are native <dialog> elements, and named' },
    schema: [],
    messages: {
      noHook:
        'role="dialog" on an element promises a focus trap and an inert page it does not ' +
        'have: use `DialogShell` or a `<dialog>` shown with `showModal`.',
      unnamed: 'this dialog has no accessible name, so it is announced as a group.',
    },
  },
  create(context) {
    const named = (attributes) =>
      attributes.some(
        (a) =>
          a.type === 'JSXSpreadAttribute' ||
          a.name?.name === 'aria-label' ||
          a.name?.name === 'aria-labelledby',
      );

    return {
      JSXOpeningElement(node) {
        const tag = node.name.type === 'JSXIdentifier' ? node.name.name : null;
        const role = node.attributes.find(
          (a) => a.type === 'JSXAttribute' && a.name?.name === 'role',
        );
        if (role && literals(role.value).some((l) => text(l) === 'dialog')) {
          context.report({ node, messageId: 'noHook' });
        }
        if ((tag === 'dialog' || tag === 'DialogShell') && !named(node.attributes)) {
          context.report({ node, messageId: 'unnamed' });
        }
      },
    };
  },
};
