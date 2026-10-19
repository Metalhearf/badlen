import { literals, split, text, utilities } from './class-lists.mjs';

/** The prop a card hands its chart's box down through, when the caller owns the height. */
const HANDED_DOWN = 'chartHeightClass';

/**
 * Every chart box owns a height, and a floor is not one.
 *
 * `ChartFrame` puts a `<ResponsiveContainer height="100%">` inside the box its caller
 * classes, so the box has to give that percentage something to resolve against. A `height`
 * does; a `min-height` does not, and is worse than nothing: the card stands exactly as tall
 * as it would with a chart in it, and the chart inside is 0px.
 *
 * The pair that produces it is a floor together with `flex-1`, whose basis of zero leaves
 * the box no definite main size unless its own container has one. Where a row stretches the
 * card the container does have a height and the chart appears, which is why it survives on
 * every screen but the ones where the card stands alone. `h-* grow` is the fix and keeps
 * every measurement the floor was chosen for.
 *
 * This was a regular expression over the sources, reading each `<ChartFrame …>` up to the
 * first `>`. The front page hands its box down as a prop and so was in no tag at all:
 * `chartHeightClass="min-h-40 flex-1"` left the net-worth chart 0px tall with all three
 * cases green. Both places are read here, and a box this cannot read is said so rather
 * than passed.
 */
export const chartBox = {
  meta: {
    type: 'problem',
    docs: { description: 'a chart box carries a height, never a floor behind flex-1' },
    schema: [],
    messages: {
      floored:
        "`{{floor}}` with `{{flex}}` gives the chart's 100% height nothing to resolve " +
        'against: the card stands as tall as the floor and the chart inside it is 0px. ' +
        'Write the height as `h-*` and let it grow.',
      noHeight:
        'this box grows and carries no height of its own, so the chart inside it resolves ' +
        'its 100% against nothing. Give it an `h-*` to grow from.',
      unreadable:
        'the classes of this chart box are not written here, so nothing can say whether it ' +
        'carries a height. Write them on the frame, or hand them down as `' +
        HANDED_DOWN +
        '`, which is read too.',
    },
  },
  create(context) {
    /** `h-40`, never the `h` of `min-h-40`: a floor is not a height. */
    const HEIGHT = /^h-/;
    const FLOOR = /^min-h-(.+)$/;
    const FLEX = new Set(['flex-1', 'grow']);

    const check = (node, classList) => {
      let flex = null;
      let floor = null;
      let height = false;
      for (const utility of utilities(classList)) {
        const { variants, base } = split(utility);
        if (FLEX.has(base)) flex = base;
        // A floor behind a variant is the 36px touch target, which answers for itself,
        // and `min-h-0` is the opposite of a floor: it lets a flex child shrink.
        else if (!variants && FLOOR.exec(base)?.[1] !== undefined && base !== 'min-h-0')
          floor = base;
        else if (!variants && HEIGHT.test(base)) height = true;
      }
      if (flex && floor) context.report({ node, messageId: 'floored', data: { floor, flex } });
      else if (flex && !height) context.report({ node, messageId: 'noHeight' });
    };

    /** Whether every hole in the class list is the prop this rule reads at its call sites. */
    const readable = (value) => {
      const holes = [];
      const walk = (node) => {
        if (!node) return;
        if (node.type === 'JSXExpressionContainer') return walk(node.expression);
        if (node.type === 'TemplateLiteral') return node.expressions.forEach(walk);
        if (node.type === 'Literal' && typeof node.value === 'string') return;
        holes.push(node);
      };
      walk(value);
      return holes.every((h) => h.type === 'Identifier' && h.name === HANDED_DOWN);
    };

    const attribute = (opening, name) =>
      opening.attributes.find((a) => a.type === 'JSXAttribute' && a.name?.name === name);

    return {
      'JSXOpeningElement[name.name="ChartFrame"]'(node) {
        const className = attribute(node, 'className');
        if (!className) return;
        if (!readable(className.value)) {
          context.report({ node: className, messageId: 'unreadable' });
          return;
        }
        check(className, literals(className.value).map(text).join(' '));
      },
      [`JSXAttribute[name.name="${HANDED_DOWN}"]`](node) {
        if (!readable(node.value)) {
          context.report({ node, messageId: 'unreadable' });
          return;
        }
        check(node, literals(node.value).map(text).join(' '));
      },
    };
  },
};
