import { createContext, useContext, type ReactNode } from 'react';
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

/** Chart-formatter helpers for privacy mode. Recharts tick/tooltip formatters are
 * plain functions (not React nodes), so they cannot use <Money>; a chart calls this
 * hook and wraps its euro formatters. The hook subscribes to the context, so toggling
 * privacy re-renders the chart and re-runs the formatters.
 *  - `axis`   hides axis tick labels entirely (keeps the curve shape, drops the scale)
 *  - `amount` masks a formatted euro string in tooltips (keeps the EUR sign) */
export function usePrivacyFormat() {
  const { hidden } = usePrivacy();
  return {
    hidden,
    axis: (formatted: string) => (hidden ? '' : formatted),
    amount: (formatted: string) => (hidden ? maskedEur() : formatted),
  };
}

/**
 * Masks euro amounts embedded in a text string (keeps the rest, e.g. a sentence or an
 * "18 900 EUR (54 %)" detail), leaving percentages and words intact.
 *
 * What an amount looks like is asked of `maskAmounts`, which derives it from the very
 * formatter that wrote the amount. It used to be described here a second time, by a
 * regular expression expecting the digits and then the sign — French's order. An
 * English reader gets `€18,900.00`, which that pattern did not match, so the mode was
 * on and every amount inside a sentence stayed on screen. Nothing here describes an
 * amount any more, so the two cannot come apart again.
 */
export function MoneyText({ children }: { children: string }) {
  const { hidden } = usePrivacy();
  if (!hidden || typeof children !== 'string') return <>{children}</>;
  return <>{maskAmounts(children)}</>;
}

/** Wraps a (pre-formatted) euro amount so it is masked in privacy mode. Renders
 * a fixed dotted placeholder (keeps the EUR sign for context, hides digits AND
 * magnitude) rather than a blur, which is too easy to read through. */
export function Money({ children }: { children: ReactNode }) {
  const { hidden } = usePrivacy();
  const { t } = useTranslation();
  if (!hidden) return <>{children}</>;
  return (
    <span className="select-none tracking-[0.15em]" aria-label={t('privacy.maskedAmount')}>
      {maskedEur()}
    </span>
  );
}
