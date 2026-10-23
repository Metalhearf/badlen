import { useEffect, useRef, useState } from 'react';

/**
 * Where a refused submit leaves the reader: on the first field in error, or else on the
 * form's own `Refusal`. Call `refused()` after setting the error, once it is rendered the
 * focus moves, even when the same sentence is refused twice running.
 */
export function useRefusalFocus<T extends HTMLElement = HTMLFormElement>() {
  const ref = useRef<T>(null);
  const [refusals, setRefusals] = useState(0);
  useEffect(() => {
    if (refusals === 0) return;
    const root = ref.current;
    (
      root?.querySelector<HTMLElement>('[aria-invalid="true"]') ??
      root?.querySelector<HTMLElement>('[data-refusal]')
    )?.focus();
  }, [refusals]);
  return [ref, () => setRefusals((n) => n + 1)] as const;
}
