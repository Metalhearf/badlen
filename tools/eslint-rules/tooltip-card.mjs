/** The two files the card's class is allowed to appear in: where it is declared and spent. */
const OWNERS = ['/lib/chart.ts', '/components/analytics/chartKit.tsx'];

/** A call on `something.amount(…)`, which is the privacy mask over a figure. */
const masks = (node) =>
  node.type === 'CallExpression' &&
  node.callee.type === 'MemberExpression' &&
  !node.callee.computed &&
  node.callee.property.name === 'amount';

/**
 * No bubble draws its own card, and no formatter masks its own amount.
 *
 * The card is where the decision about a hover bubble is taken, so a bubble drawing its own
 * is a bubble outside it: six of them did, which is how the fees chart could leak while
 * eleven charts were fine. `lib/chart.ts` declares the class and `chartKit.tsx` is the one
 * file that spends it.
 *
 * The mask belongs to the card for the same reason. A formatter that masks is a formatter
 * whose neighbour may not, and the reader hovering one has no way of telling which of the
 * two they are on.
 *
 * It was a scan of the sources in `apps/web/src/components/tooltipCard.test.ts`, which
 * asked for `formatter=` and the mask on one line. Prettier wraps a formatter of any
 * length, and a masked amount on the line under `formatter={(v, n) => [` left both cases
 * green. What the bubbles really draw on screen is `tooltipPrivacy.test.tsx`.
 */
export const tooltipCard = {
  meta: {
    type: 'problem',
    docs: { description: 'the hover bubble draws one card and masks in one place' },
    schema: [],
    messages: {
      spent:
        '`TOOLTIP_CARD` is spent outside chartKit.tsx, so this bubble draws a card of its ' +
        'own and stands outside every decision taken about the others.',
      masked:
        'this formatter masks its own amount. The card masks, so a formatter that does it ' +
        'too is one whose neighbour may not, and the reader cannot tell which they are on.',
    },
  },
  create(context) {
    const file = context.filename.replace(/\\/g, '/');
    const owner = OWNERS.some((o) => file.endsWith(o));

    /** Every masking call under a node, however deep the formatter nests it. */
    const walk = (node, seen = new Set()) => {
      if (!node || typeof node !== 'object' || seen.has(node)) return;
      seen.add(node);
      if (Array.isArray(node)) {
        for (const child of node) walk(child, seen);
        return;
      }
      if (node.type && masks(node)) context.report({ node, messageId: 'masked' });
      for (const [key, child] of Object.entries(node))
        if (key !== 'parent' && child && typeof child === 'object') walk(child, seen);
    };

    return {
      'Identifier[name="TOOLTIP_CARD"]'(node) {
        // `import { TOOLTIP_CARD }` holds the name twice, as the export and as the
        // binding; the binding is the one reported, so an import is one finding.
        if (node.parent.type === 'ImportSpecifier' && node.parent.imported === node) return;
        if (!owner) context.report({ node, messageId: 'spent' });
      },
      'JSXAttribute[name.name=/^(formatter|labelFormatter)$/]'(node) {
        walk(node.value);
      },
      // The helper that builds a formatter for a caller, which is the other half of the
      // same prop and reads as a plain call rather than as an attribute.
      'CallExpression[callee.name="eurTooltip"]'(node) {
        walk(node.arguments);
      },
    };
  },
};
