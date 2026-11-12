import { literals, text } from './class-lists.mjs';

/**
 * What a panel calling itself a dialog owes a visitor with no mouse.
 *
 * `useDialogFocus` is the hook that gives one its keyboard: it takes focus when the panel
 * opens, keeps `Tab` inside it, closes on `Escape` and hands focus back to whatever opened
 * it. `apps/web/src/test/dialogFocus.test.tsx` proves the hook does all four against a
 * dialog it renders; what a linter adds is that every panel in the app asks for it, and on
 * the panel itself rather than on the backdrop around it, which is what the click-outside
 * handler owns and over which a focus trap traps nothing.
 *
 * The name is checked in the same pass: an unnamed dialog is announced as a group.
 */
export const dialogKeyboard = {
  meta: {
    type: 'problem',
    docs: { description: 'every role="dialog" panel takes its keyboard from useDialogFocus' },
    schema: [],
    messages: {
      noHook:
        'this dialog does not carry the ref of a `useDialogFocus` call, so it has no focus ' +
        'trap, no Escape and no focus to hand back.',
      unnamed: 'this dialog has no accessible name, so it is announced as a group.',
    },
  },
  create(context) {
    /** Names bound to a `useDialogFocus(...)` call anywhere in this file. */
    const panelRefs = new Set();

    const named = (attributes) =>
      attributes.some(
        (a) =>
          a.type === 'JSXAttribute' &&
          (a.name?.name === 'aria-label' || a.name?.name === 'aria-labelledby'),
      );

    const trapped = (attributes) =>
      attributes.some((a) => {
        if (a.type !== 'JSXAttribute' || a.name?.name !== 'ref') return false;
        const value = a.value?.type === 'JSXExpressionContainer' ? a.value.expression : null;
        // A panel kept mounted while closed hands the ref over only when open.
        const ref = value?.type === 'ConditionalExpression' ? value.consequent : value;
        return ref?.type === 'Identifier' && panelRefs.has(ref.name);
      });

    const dialogs = [];

    return {
      'VariableDeclarator > CallExpression'(node) {
        if (node.callee.type !== 'Identifier' || node.callee.name !== 'useDialogFocus') return;
        const id = node.parent.id;
        if (id.type === 'Identifier') panelRefs.add(id.name);
      },
      JSXElement(node) {
        const attributes = node.openingElement.attributes;
        const role = attributes.find((a) => a.type === 'JSXAttribute' && a.name?.name === 'role');
        if (!role || !literals(role.value).some((l) => text(l) === 'dialog')) return;
        dialogs.push(node.openingElement);
      },
      'Program:exit'() {
        for (const opening of dialogs) {
          if (!trapped(opening.attributes)) context.report({ node: opening, messageId: 'noHook' });
          if (!named(opening.attributes)) context.report({ node: opening, messageId: 'unnamed' });
        }
      },
    };
  },
};
