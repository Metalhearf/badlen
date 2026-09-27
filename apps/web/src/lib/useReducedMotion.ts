import { useEffect, useState } from 'react';

const QUERY = '(prefers-reduced-motion: reduce)';

/**
 * Whether the reader asked their system for less movement, now and on every later change.
 *
 * For the movement a stylesheet cannot reach: `motion-reduce:` covers a transition or a
 * keyframe, but not a width a component computes on every tick.
 */
export function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(() => window.matchMedia(QUERY).matches);
  useEffect(() => {
    const list = window.matchMedia(QUERY);
    // The preference may have moved between the first render and this effect.
    setReduced(list.matches);
    const onChange = (e: MediaQueryListEvent) => setReduced(e.matches);
    list.addEventListener('change', onChange);
    return () => list.removeEventListener('change', onChange);
  }, []);
  return reduced;
}
