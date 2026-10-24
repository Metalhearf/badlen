import { literals, split, text, utilities } from './class-lists.mjs';

/** `9` is `2.25rem`: a floor (`min-h`/`min-w`) or a drawn square (`h`/`w`). */
const FLOOR_UTILITIES = new Set(['min-h-9', 'min-w-9', 'h-9', 'w-9']);

/**
 * The 36px touch floor, and the one question it is allowed to ask.
 *
 * The floor exists so a finger can hit a control, and a finger is a pointing device, so the
 * query is `pointer: coarse` and never a width. Written as a width it is wrong in both
 * directions at once: a narrow laptop window driven by a mouse gets the thumb sizes, and a
 * tablet in landscape is wide enough to get the pointer sizes under a thumb.
 *
 * `any-pointer: coarse` is refused for the same reason the width was: it is true of every
 * touch-screen laptop, so it hands the floor back to the mouse that started this.
 *
 * Whether a rendered target really is 36px is a question only a browser answers, and
 * `tools/touch.mjs` is what asks it. This is the spelling, which is all a linter can see.
 */
export const touchFloor = {
  meta: {
    type: 'problem',
    docs: { description: 'ask the pointer for the 36px touch floor, never a breakpoint' },
    schema: [],
    messages: {
      breakpoint:
        '`{{utility}}` puts the 36px floor behind `{{variants}}`. A finger is a pointer, ' +
        'not a width: ask for it with `pointer-coarse:`.',
      anyPointer:
        '`{{utility}}` reads `any-pointer: coarse`, which is true of every touch-screen ' +
        'laptop and hands the floor back to the mouse. Use `pointer-coarse:`.',
      slider:
        'a range input renders 16px tall, thumb included, and no padding changes that. ' +
        'Give it `pointer-coarse:min-h-9`, which grows the box and leaves the track where ' +
        'it was.',
      segment:
        'a legend row lit by `highlight()` is a target, since a tap lights it, and nothing ' +
        'else lists it for the floor: give it `pointer-coarse:min-h-9`.',
      thinExemption:
        '`data-touch-exempt` claims WCAG 2.5.5 without an argument. Write out which ' +
        'full-size control offers the same function on the same page.',
    },
  },
  create(context) {
    const check = (node) => {
      for (const utility of utilities(text(node))) {
        const { variants, base } = split(utility);
        if (variants.includes('any-pointer-coarse:')) {
          context.report({ node, messageId: 'anyPointer', data: { utility } });
          continue;
        }
        if (!variants || !FLOOR_UTILITIES.has(base)) continue;
        if (!variants.includes('pointer-coarse:'))
          context.report({ node, messageId: 'breakpoint', data: { utility, variants } });
      }
    };
    /** Every class this element asks for, `clsx` arms and template holes included. */
    const classList = (opening) => {
      const attribute = opening.attributes.find(
        (a) => a.type === 'JSXAttribute' && a.name?.name === 'className',
      );
      return attribute ? literals(attribute.value).map(text).join(' ') : '';
    };

    /** The class list again, with a constant it names read through. */
    const resolvedClassList = (opening) => {
      const expression = attribute(opening, 'className')?.value?.expression;
      const holes = expression?.type === 'TemplateLiteral' ? expression.expressions : [expression];
      const scope = context.sourceCode.getScope(opening);
      const constants = holes
        .filter((hole) => hole?.type === 'Identifier')
        .map((hole) => scope.references.find((r) => r.identifier === hole)?.resolved)
        .flatMap((v) => literals(v?.defs[0]?.node.init).map(text));
      return [classList(opening), ...constants].join(' ');
    };

    const attribute = (opening, name) =>
      opening.attributes.find((a) => a.type === 'JSXAttribute' && a.name?.name === name);

    return {
      Literal: (node) => {
        if (typeof node.value === 'string') check(node);
      },
      TemplateElement: check,
      /**
       * A slider has no size of its own worth the name: `input[type="range"]` renders 308
       * by 16 in this engine, and the four of this app all measured that under a finger.
       */
      'JSXOpeningElement[name.name="input"]': (node) => {
        const type = attribute(node, 'type');
        if (!type || !literals(type.value).some((l) => text(l) === 'range')) return;
        if (!classList(node).includes('pointer-coarse:min-h-9'))
          context.report({ node, messageId: 'slider' });
      },
      /**
       * A legend row was in no list of controls: `touchFloor.test.tsx` asks the components
       * it names, and the sweep saw only what is focusable, so twenty of them sat at 16px.
       */
      'JSXOpeningElement[name.name=/^[a-z]/]': (node) => {
        const lit = node.attributes.some(
          (a) => a.type === 'JSXSpreadAttribute' && a.argument.callee?.name === 'highlight',
        );
        if (lit && !utilities(resolvedClassList(node)).includes('pointer-coarse:min-h-9'))
          context.report({ node, messageId: 'segment' });
      },
      /**
       * The one way out, and what it costs to take it. WCAG 2.5.5 exempts a control whose
       * function another control on the same page offers at full size, which is a fact
       * about a pair of controls and not about one of them, so it is claimed in the markup
       * and the claim carries its argument. `tools/touch.mjs` prints every claim it finds.
       */
      'JSXAttribute[name.name="data-touch-exempt"]': (node) => {
        const why = literals(node.value).map(text).join(' ');
        if (why.trim().split(/\s+/).filter(Boolean).length < 5)
          context.report({ node, messageId: 'thinExemption' });
      },
    };
  },
};
