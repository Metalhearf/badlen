import {
  Fragment,
  cloneElement,
  createContext,
  isValidElement,
  useContext,
  useMemo,
  useRef,
  useState,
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
  // before being hidden, a flash here would defeat the whole point of the mode.
  const [hidden, setHidden] = usePreference('amountsHidden', false);
  return (
    <Ctx.Provider value={{ hidden, toggle: () => setHidden(!hidden) }}>{children}</Ctx.Provider>
  );
}

export function usePrivacy() {
  return useContext(Ctx);
}

/**
 * The switch as it stood when this subtree mounted, held still for as long as it lives.
 *
 * For the loading skeletons, whose DOM is rewritten after React has committed it
 * (`ghost/GhostPage.tsx`): a toggle under them asks React to swap a text node for a
 * `<span>`, and the text node is no longer where React left it.
 */
export function HeldPrivacy({ children }: { children: ReactNode }) {
  const { hidden } = usePrivacy();
  const held = useRef(hidden);
  const value = useMemo(() => ({ hidden: held.current, toggle: () => {} }), []);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

/**
 * Inside this, `Money` and `MoneyText` draw amounts as they are: one container lifting the
 * switch for everything under it, however deep.
 */
const Plain = createContext(false);

export function PlainAmounts({ children }: { children: ReactNode }) {
  return <Plain.Provider value={true}>{children}</Plain.Provider>;
}

/** Whether the switch applies here: on, and not lifted by an enclosing `PlainAmounts`. */
export function useMasking(): boolean {
  const { hidden } = usePrivacy();
  const plain = useContext(Plain);
  return hidden && !plain;
}

/**
 * What a box holding the reader's own figure shows while amounts are hidden: bullets until
 * the box has focus, as a password field would. A figure the reader must edit cannot be
 * a `Money`, so this is what keeps the switch's promise for the fields.
 */
export function useMaskedValue(value: string) {
  const masking = useMasking();
  const [focused, setFocused] = useState(false);
  return {
    value: masking && !focused && value !== '' ? '••••' : value,
    onFocus: () => setFocused(true),
    onBlur: () => setFocused(false),
  };
}

/** Chart-formatter helpers for privacy mode. Recharts formatters are plain functions and
 * not React nodes, so they cannot use `<Money>`; the hook subscribes to the context, so
 * toggling privacy re-renders the chart and re-runs the formatters.
 *  - `axis`   hides axis tick labels entirely (keeps the curve shape, drops the scale)
 *  - `amount` masks one formatted euro string (keeps the EUR sign)
 *  - `text`   masks the amounts named inside a string that cannot be a node, so most often
 *             an attribute the browser draws out of the app's reach */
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
 * Masks the amounts of a string that is only ever heard, in words: a masked amount's dots
 * would be read out as a row of bullets. `plain` is `TooltipCard`'s `typedInPage`.
 */
export function useSpokenAmounts(plain = false) {
  const masking = useMasking();
  const { t } = useTranslation();
  const word = t('privacy.maskedAmount').toLowerCase();
  return (text: string) =>
    masking && !plain ? maskAmounts(text).replaceAll(maskedEur(), word) : text;
}

/**
 * Masks every euro amount inside a subtree, string by string, leaving percentages and
 * words intact.
 *
 * What an amount looks like is asked of `maskAmounts`, which derives it from the very
 * formatter that wrote it. Nothing here describes an amount, because a pattern written for
 * one language matches nothing in the other and the mode then stays silently off.
 *
 * It takes a subtree and not one string, so a container carries the rule for everything
 * drawn inside it. It reaches the subtree's own strings and not inside the components in
 * it, so a figure handed to a component as a prop is that component's to mask.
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
