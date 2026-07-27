import { createContext, useContext, type ReactNode } from 'react';
import { usePersistentState } from './usePersistentState';

interface PrivacyCtx {
  hidden: boolean;
  toggle: () => void;
}
const Ctx = createContext<PrivacyCtx>({ hidden: false, toggle: () => {} });

/** Privacy mode: when on, euro amounts are masked (percentages stay visible).
 * Persisted locally so it survives reloads. */
export function PrivacyProvider({ children }: { children: ReactNode }) {
  const [hidden, setHidden] = usePersistentState<boolean>('badlen:pref:hideAmounts', false);
  return <Ctx.Provider value={{ hidden, toggle: () => setHidden((h) => !h) }}>{children}</Ctx.Provider>;
}

export function usePrivacy() {
  return useContext(Ctx);
}

// Matches a euro amount inside prose: digits + separators (+ optional k/M/Md) + EUR.
// \s covers the non-breaking spaces formatEur uses as thousands separators.
const EUR_IN_TEXT = /\d[\d\s.,]*\s*(?:k|M|Md|bn)?\s*€/g;

/** Masks euro amounts embedded in a text string (keeps the rest, e.g. a sentence
 * or an "18 900 EUR (54 %)" detail), leaving percentages and words intact. */
export function MoneyText({ children }: { children: string }) {
  const { hidden } = usePrivacy();
  if (!hidden || typeof children !== 'string') return <>{children}</>;
  return <>{children.replace(EUR_IN_TEXT, '••• €')}</>;
}

/** Wraps a (pre-formatted) euro amount so it is masked in privacy mode. Renders
 * a fixed dotted placeholder (keeps the EUR sign for context, hides digits AND
 * magnitude) rather than a blur, which is too easy to read through. */
export function Money({ children }: { children: ReactNode }) {
  const { hidden } = usePrivacy();
  if (!hidden) return <>{children}</>;
  return (
    <span className="select-none tracking-[0.15em]" aria-label="montant masque">
      ••••&nbsp;€
    </span>
  );
}
