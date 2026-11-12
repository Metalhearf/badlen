import { announceOutcomes } from './announce-outcomes.mjs';
import { borderColour } from './border-colour.mjs';
import { busyNotDisabled } from './busy-not-disabled.mjs';
import { chartBox } from './chart-box.mjs';
import { chartTooltip } from './chart-tooltip.mjs';
import { dialogKeyboard } from './dialog-keyboard.mjs';
import { dialogShell } from './dialog-shell.mjs';
import { focusRing } from './focus-ring.mjs';
import { listboxName } from './listbox-name.mjs';
import { measure } from './measure.mjs';
import { takeThePoint } from './take-the-point.mjs';
import { selfTintedGround } from './self-tinted-ground.mjs';
import { tooltipCard } from './tooltip-card.mjs';
import { trustedIp } from './trusted-ip.mjs';
import { touchFloor } from './touch-floor.mjs';

/**
 * House rules about the shape of this app's markup, and of the doors behind it.
 *
 * Each one replaces a vitest file that read `src/` off disk with a regular expression. The
 * report from the quality review measured what that cost: a floor deleted from a named
 * control left twenty-one tests green because another element of the same file still
 * carried the string, and a route added with double quotes escaped the isolation suite
 * entirely. Neither is possible here: a rule reads values, not spelling, and a comment is
 * not a node.
 */
export default {
  rules: {
    'announce-outcomes': announceOutcomes,
    'border-colour': borderColour,
    'busy-not-disabled': busyNotDisabled,
    'chart-box': chartBox,
    'chart-tooltip': chartTooltip,
    'dialog-keyboard': dialogKeyboard,
    'dialog-shell': dialogShell,
    'focus-ring': focusRing,
    'listbox-name': listboxName,
    measure,
    'take-the-point': takeThePoint,
    'self-tinted-ground': selfTintedGround,
    'tooltip-card': tooltipCard,
    'touch-floor': touchFloor,
    'trusted-ip': trustedIp,
  },
};
