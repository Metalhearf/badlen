import { literals, text } from './class-lists.mjs';

/**
 * A list that opens has to say what it is a list of.
 *
 * `listbox` is one of the roles whose name comes from the author and from nowhere else:
 * unlike a button it is never named by what it contains, so a list of five categories with
 * no label is announced as "list box, five items" and nothing more (WCAG 4.1.2). Sixteen of
 * this app's twenty-six lists opened in that state, and only the overlay run of
 * `tools/a11y.mjs` could see it, a closed list being in no accessibility tree at all.
 *
 * Which name the open list ends up with is a question for a renderer, and
 * `apps/web/src/test/listboxName.test.tsx` renders a `Select` to ask it. The half that is
 * here is that every list in the app asks for a name at all. It was a regular expression
 * over `src/` in that same file, looking for `role="listbox"`: writing the role
 * `role={'listbox'}` instead left the multi-select list nameless with all 1 974 tests of
 * the browser suite green. A quote is not part of a value, which is why this is a rule.
 */
export const listboxName = {
  meta: {
    type: 'problem',
    docs: { description: 'every list that opens carries a name of its own' },
    schema: [],
    messages: {
      unnamed:
        'this list takes its name from the author and has none, so it is announced as ' +
        '"list box" and the count of its items. Give it `aria-label`, or point ' +
        '`aria-labelledby` at whatever on screen says what the list is for.',
    },
  },
  create(context) {
    // A `{...props}` spread does not excuse the name: a rule that accepts what it cannot
    // read answers green on the lists it never looked at.
    const named = (attributes) =>
      attributes.some(
        (a) =>
          a.type === 'JSXAttribute' &&
          (a.name?.name === 'aria-label' || a.name?.name === 'aria-labelledby'),
      );

    return {
      JSXOpeningElement(node) {
        const role = node.attributes.find(
          (a) => a.type === 'JSXAttribute' && a.name?.name === 'role',
        );
        if (!role || !literals(role.value).some((l) => text(l) === 'listbox')) return;
        if (!named(node.attributes)) context.report({ node, messageId: 'unnamed' });
      },
    };
  },
};
