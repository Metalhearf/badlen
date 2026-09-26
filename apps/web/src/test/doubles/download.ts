import { vi } from 'vitest';
import { onDoubleReset } from './registry';

/**
 * The one double of `lib/download`. Three suites replaced it, two only to keep jsdom
 * from being asked to navigate and one to read the filename that was written.
 */
declare global {
  var __badlenDownloadDouble: { downloadBlob: ReturnType<typeof make> } | undefined;
}

const make = () => vi.fn((_filename: string, _content: string | Blob, _mime?: string) => {});

const store = (globalThis.__badlenDownloadDouble ??= { downloadBlob: make() });

export const { downloadBlob } = store;

onDoubleReset(() => {
  downloadBlob.mockReset();
});
