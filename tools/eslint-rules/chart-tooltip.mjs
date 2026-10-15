/**
 * No chart leaves its hover bubble to recharts' own item renderer.
 *
 * That renderer writes each item with `color: entry.color`, which is the stroke of a line
 * or the fill of a bar, and a literal `#000` when the series declares no colour of its own,
 * as a bar or a pie coloured per `<Cell>` both do. So the amount takes the hue of the thing
 * measured and no palette is ever consulted, while `index.css` says the `--c-*` set are
 * fills and strokes and not ink. `--brand`, the two polarities and `--ink-faint` clear the
 * floor everywhere, which is exactly why the defect was invisible on most of the charts.
 *
 * It moves the bubble to its new point by animating the translation as well, so it slides
 * across the plot and the reader's eye follows the trip instead of reading the figure.
 *
 * `contentStyle` and `itemStyle` are the two props a colour gets repaired through instead
 * of moved, and `contentStyle` cannot repair it anyway: it dresses the envelope, and the
 * colour hiding the amount is an inline style on the item inside.
 *
 * This was a scan of the sources in `apps/web/src/components/chartTooltip.test.ts`, which
 * read every `<Tooltip` it found in the text. A JSX comment saying that a bare `<Tooltip />`
 * would take its colour from the series, and that `contentStyle=` cannot repair it, turned
 * three of its cases red for naming them. A comment is not a node.
 */
export const chartTooltip = {
  meta: {
    type: 'problem',
    docs: { description: "no chart leaves its hover bubble to recharts' item renderer" },
    schema: [],
    messages: {
      noContent:
        "this bubble is recharts' own, so it writes each amount in the colour of the " +
        'series and `#000` where a series has none. Give it `content={…}`, which is what ' +
        'spends the colour on the dot and the theme ink on the words.',
      travelling:
        'this bubble slides across the plot to its new point, so the reader follows the ' +
        'trip instead of reading the figure. Add `isAnimationActive={false}`.',
      styled:
        '`{{prop}}` dresses the envelope, and the colour hiding the amount is an inline ' +
        'style on the item inside: it repairs nothing. Draw the bubble with `content`.',
    },
  },
  create(context) {
    const attribute = (node, name) =>
      node.attributes.find((a) => a.type === 'JSXAttribute' && a.name?.name === name);

    const off = (value) =>
      value?.type === 'JSXExpressionContainer' &&
      value.expression.type === 'Literal' &&
      value.expression.value === false;

    return {
      'JSXOpeningElement[name.name="Tooltip"]'(node) {
        if (!attribute(node, 'content')) context.report({ node, messageId: 'noContent' });
        if (!off(attribute(node, 'isAnimationActive')?.value))
          context.report({ node, messageId: 'travelling' });
      },
      'JSXAttribute[name.name=/^(contentStyle|itemStyle)$/]'(node) {
        context.report({ node, messageId: 'styled', data: { prop: node.name.name } });
      },
    };
  },
};
