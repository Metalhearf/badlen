/**
 * A button sending its own request says so with `busy`, never with `disabled`.
 *
 * A focused button that turns disabled loses the focus to `<body>`, so a keyboard reader who
 * pressed Save is thrown back to the top of the page, and the next `Tab` starts over from
 * the sidebar. `Button`'s `busy` refuses a second press and keeps the focus. What a linter
 * can tie to the press is a mutation the same element starts, or the submit of its form.
 */
export const busyNotDisabled = {
  meta: {
    type: 'problem',
    docs: { description: 'a Button waiting on its own request takes busy, not disabled' },
    schema: [],
    messages: {
      disabled:
        'this button is disabled by the request it starts, which drops the focus to the ' +
        'page; `busy={{{flag}}}` refuses the second press and keeps the focus.',
      raw:
        'this button is disabled by the request it starts, which drops the focus to the ' +
        'page; `aria-disabled` and a click that does nothing keep it.',
    },
  },
  create(context) {
    const source = context.sourceCode;
    const attribute = (opening, name) =>
      opening.attributes.find((a) => a.type === 'JSXAttribute' && a.name?.name === name);
    const expression = (attr) =>
      attr?.value?.type === 'JSXExpressionContainer' ? attr.value.expression : null;

    return {
      JSXOpeningElement(opening) {
        const name = opening.name.type === 'JSXIdentifier' ? opening.name.name : null;
        if (name !== 'Button' && name !== 'button') return;
        const disabled = expression(attribute(opening, 'disabled'));
        if (
          disabled?.type !== 'MemberExpression' ||
          disabled.property.type !== 'Identifier' ||
          disabled.property.name !== 'isPending'
        )
          return;
        const owner = source.getText(disabled.object);
        // `busy` with another request: `disabled` is waiting on someone else's press.
        const busy = expression(attribute(opening, 'busy'));
        if (busy && !source.getText(busy).includes(`${owner}.`)) return;
        const type = attribute(opening, 'type');
        const submits = type?.value?.type === 'Literal' && type.value.value === 'submit';
        const onClick = expression(attribute(opening, 'onClick'));
        const starts =
          onClick && new RegExp(`\\b${owner}\\.mutate(Async)?\\(`).test(source.getText(onClick));
        if (submits || starts)
          context.report({
            node: disabled,
            messageId: name === 'Button' ? 'disabled' : 'raw',
            data: { flag: source.getText(disabled) },
          });
      },
    };
  },
};
