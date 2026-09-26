import { vi } from 'vitest';
import { onDoubleReset } from './registry';

/**
 * The one double of `lib/clipboard`. jsdom has no `navigator.clipboard` and no
 * `execCommand`, so the two suites that press a copy button replace the module rather
 * than the browser.
 */
declare global {
  var __badlenClipboardDouble: { copyText: ReturnType<typeof make> } | undefined;
}

const make = () => vi.fn(async (_text: string) => true);

const store = (globalThis.__badlenClipboardDouble ??= { copyText: make() });

export const { copyText } = store;

onDoubleReset(() => {
  copyText.mockReset();
});
