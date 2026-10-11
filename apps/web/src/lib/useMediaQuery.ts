import { useEffect, useState } from 'react';

/**
 * Whether the viewport matches, now and on every later change to it.
 *
 * For a layout decision JavaScript has to take rather than hand to a breakpoint: a
 * component that must not *exist* under a width, instead of merely being hidden there,
 * cannot be governed by a `lg:` class.
 */
export function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const list = window.matchMedia(query);
    // The viewport may have moved between the first render and this effect.
    setMatches(list.matches);
    const onChange = (e: MediaQueryListEvent) => setMatches(e.matches);
    list.addEventListener('change', onChange);
    return () => list.removeEventListener('change', onChange);
  }, [query]);
  return matches;
}
