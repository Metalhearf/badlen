import {
  Fragment,
  cloneElement,
  createContext,
  isValidElement,
  useContext,
  type ReactElement,
  type ReactNode,
} from 'react';
import { useTranslation } from 'react-i18next';
import { maskAmounts, maskedEur } from './format';
import { usePreference } from './preferences';

interface PrivacyCtx {
  hidden: boolean;
  toggle: () => void;
}
const Ctx = createContext<PrivacyCtx>({ hidden: false, toggle: () => {} });

/** Privacy mode: when on, euro amounts are masked (percentages stay visible).
 * Persisted locally so it survives reloads. */
export function PrivacyProvider({ children }: { children: ReactNode }) {
  // Follows the account, and seeded from the local cache so the amounts are never drawn
  // before being hidden — a flash here would defeat the whole point of the mode.
  const [hidden, setHidden] = usePreference('amountsHidden', false);
  return (
    <Ctx.Provider value={{ hidden, toggle: () => setHidden(!hidden) }}>{children}</Ctx.Provider>
  );
}

export function usePrivacy() {
  return useContext(Ctx);
}

/**
 * Inside this, `Money` and `MoneyText` draw amounts as they are: one container lifting
 * the switch for everything under it, however deep. `TooltipCard` is the only caller,
 * and says there which bubbles have nothing to hide.
 */
const Plain = createContext(false);

export function PlainAmounts({ children }: { children: ReactNode }) {
  return <Plain.Provider value={true}>{children}</Plain.Provider>;
}

/** Whether the switch applies here: on, and not lifted by an enclosing `PlainAmounts`. */
function useMasking(): boolean {
  const { hidden } = usePrivacy();
  const plain = useContext(Plain);
  return hidden && !plain;
}

/** Chart-formatter helpers for privacy mode. Recharts tick/tooltip formatters are
 * plain functions (not React nodes), so they cannot use <Money>; a chart calls this
 * hook and wraps its euro formatters. The hook subscribes to the context, so toggling
 * privacy re-renders the chart and re-runs the formatters.
 *  - `axis`   hides axis tick labels entirely (keeps the curve shape, drops the scale)
 *  - `amount` masks one formatted euro string (keeps the EUR sign)
 *  - `text`   masks the amounts named inside a sentence, for a string that cannot be a
 *             node and so cannot be wrapped in `MoneyText`: an attribute, most often a
 *             native `title`, which the browser draws on hover out of the app's reach */
export function usePrivacyFormat() {
  const { hidden } = usePrivacy();
  return {
    hidden,
    axis: (formatted: string) => (hidden ? '' : formatted),
    amount: (formatted: string) => (hidden ? maskedEur() : formatted),
    text: (sentence: string) => (hidden ? maskAmounts(sentence) : sentence),
  };
}

/**
 * Masks every euro amount inside a subtree, string by string (keeps the rest, e.g. a
 * sentence or an "18 900 EUR (54 %)" detail), leaving percentages and words intact.
 *
 * What an amount looks like is asked of `maskAmounts`, which derives it from the very
 * formatter that wrote the amount. It used to be described here a second time, by a
 * regular expression expecting the digits and then the sign — French's order. An
 * English reader gets `€18,900.00`, which that pattern did not match, so the mode was
 * on and every amount inside a sentence stayed on screen. Nothing here describes an
 * amount any more, so the two cannot come apart again.
 *
 * It takes a subtree and not one string so that a container can carry the rule for
 * everything drawn inside it, instead of every figure remembering to ask. It reaches
 * the subtree's own strings and not inside the components in it, so a figure handed to
 * a component as a prop is that component's to mask.
 */
export function MoneyText({ children }: { children: ReactNode }) {
  const masking = useMasking();
  if (!masking) return <>{children}</>;
  return <>{maskNode(children)}</>;
}

/** Each string of a subtree masked on its own, so no two nodes can read as one amount. */
function maskNode(node: ReactNode): ReactNode {
  if (typeof node === 'string') return maskAmounts(node);
  if (Array.isArray(node))
    return node.map((child, i) => <Fragment key={i}>{maskNode(child)}</Fragment>);
  if (isValidElement(node)) {
    const { children } = (node as ReactElement<{ children?: ReactNode }>).props;
    return children === undefined ? node : cloneElement(node, undefined, maskNode(children));
  }
  return node;
}

/** Wraps a (pre-formatted) euro amount so it is masked in privacy mode. Renders
 * a fixed dotted placeholder (keeps the EUR sign for context, hides digits AND
 * magnitude) rather than a blur, which is too easy to read through. */
export function Money({ children }: { children: ReactNode }) {
  const masking = useMasking();
  const { t } = useTranslation();
  if (!masking) return <>{children}</>;
  return (
    <span className="select-none tracking-[0.15em]" aria-label={t('privacy.maskedAmount')}>
      {maskedEur()}
    </span>
  );
}
