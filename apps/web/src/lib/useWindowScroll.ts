import { useEffect, useLayoutEffect, useRef } from 'react';
import { useLocation, useNavigationType } from 'react-router';
import { ACCOUNT_CATEGORIES } from '@badlen/shared';
import { ACCOUNTS_LINES_KEY, ACCOUNTS_OPERATIONS_KEY, ACCOUNTS_PATH } from './wealthAddress';

/** Where the window was left, by history entry. */
const left = new Map<string, number>();

/**
 * The page an address shows, its tab left out: switching tabs from a bar at the head of a
 * page keeps the reader where they are, as switching chips does. The two rails (settings,
 * tools) are pages of their own, read from their start.
 */
export function pageOf(pathname: string): string {
  const s = pathname.split('/').filter(Boolean);
  const [first = '', second = ''] = s;
  if (first === 'apprendre' && ['', 'concepts', 'pyramide'].includes(second)) return '/apprendre';
  if (s.length === 1 && [ACCOUNTS_OPERATIONS_KEY, ACCOUNTS_LINES_KEY].includes(first))
    return ACCOUNTS_PATH;
  if (ACCOUNT_CATEGORIES.includes(first))
    return `/${s.slice(0, second === 'compte' ? 3 : 1).join('/')}`;
  return pathname;
}

/**
 * A new page opens at its top; Back and Forward return to where the reader was. Neither
 * fires on a change of query or tab, nor on an address with an anchor the page scrolls to.
 */
export function useWindowScroll() {
  const { key, pathname, hash } = useLocation();
  const action = useNavigationType();
  const keyRef = useRef(key);
  const page = useRef(pageOf(pathname));

  useEffect(() => {
    window.history.scrollRestoration = 'manual';
    const save = () => left.set(keyRef.current, window.scrollY);
    window.addEventListener('scroll', save, { passive: true });
    return () => window.removeEventListener('scroll', save);
  }, []);

  useLayoutEffect(() => {
    keyRef.current = key;
    const samePage = page.current === pageOf(pathname);
    page.current = pageOf(pathname);
    if (action !== 'POP') {
      if (!samePage && !hash) window.scrollTo(0, 0);
      return;
    }
    const target = left.get(key) ?? 0;
    // The page may still be drawing its cached answers: retry until it is tall enough.
    let frames = 60;
    let raf = 0;
    const stop = () => cancelAnimationFrame(raf);
    const attempt = () => {
      window.scrollTo(0, target);
      if (Math.abs(window.scrollY - target) > 1 && --frames > 0)
        raf = requestAnimationFrame(attempt);
    };
    attempt();
    window.addEventListener('wheel', stop, { once: true, passive: true });
    window.addEventListener('touchstart', stop, { once: true, passive: true });
    return () => {
      stop();
      window.removeEventListener('wheel', stop);
      window.removeEventListener('touchstart', stop);
    };
  }, [key, pathname, hash, action]);
}
