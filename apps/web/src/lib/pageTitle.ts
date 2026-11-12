import { useEffect } from 'react';

/**
 * Names the browser tab after the screen's own heading, which a screen reader announces
 * on arrival and every screen already has; one static title left every tab the same.
 */
export function usePageTitle() {
  useEffect(() => {
    const sync = () => {
      const heading = document.querySelector('h1')?.textContent?.trim();
      const title = heading ? `${heading} · Badlen` : null;
      if (title && document.title !== title) document.title = title;
    };
    sync();
    const watch = new MutationObserver(sync);
    watch.observe(document.body, { childList: true, subtree: true, characterData: true });
    return () => watch.disconnect();
  }, []);
}
