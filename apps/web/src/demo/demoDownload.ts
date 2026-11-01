import { useEffect, useRef, useState } from 'react';

/**
 * The demonstration's heavy files, read as a stream so the loading screen can say how much
 * is left. Shared with the worker that downloads them (apps/demo/src/worker.mjs).
 */

export interface Progress {
  loaded: number;
  total: number;
}

/**
 * What the body will weigh once decoded, the unit `loaded` counts in. Content-Length is the
 * encoded size when the host compresses, so it only counts when the response says it did
 * not; otherwise the size the build recorded for the file stands in.
 */
export function expectedBytes(response: Response, recorded: number): number {
  const length = Number(response.headers.get('content-length'));
  const plain = !response.headers.get('content-encoding');
  return plain && Number.isFinite(length) && length > 0 ? length : recorded;
}

/** A file's bytes, reporting each chunk as it lands. */
export async function readCounting(
  response: Response,
  onChunk: (bytes: number) => void,
): Promise<Uint8Array<ArrayBuffer>> {
  if (!response.ok || !response.body) throw new Error(`${response.url}: ${response.status}`);
  const chunks: Uint8Array[] = [];
  let size = 0;
  const reader = response.body.getReader();
  for (let r = await reader.read(); !r.done; r = await reader.read()) {
    chunks.push(r.value);
    size += r.value.length;
    onChunk(r.value.length);
  }
  const whole = new Uint8Array(size);
  let at = 0;
  for (const chunk of chunks) {
    whole.set(chunk, at);
    at += chunk.length;
  }
  return whole;
}

/**
 * Several downloads as one. Every file's recorded size is `expect`ed up front so the total is
 * whole from the first byte, then corrected by what its response announces.
 */
export function sumProgress(report: (p: Progress) => void) {
  const progress: Progress = { loaded: 0, total: 0 };
  const send = () => report({ ...progress });
  return {
    expect(bytes: number) {
      progress.total += bytes;
      send();
    },
    add(bytes: number) {
      // A file bigger than announced must not read as "110 %".
      progress.loaded = Math.min(progress.loaded + bytes, progress.total);
      send();
    },
  };
}

/** `3,2 Mo` in the reader's language: a no-break space before the unit, one decimal. */
export function formatMegabytes(bytes: number, lang: string): string {
  const unit = lang.startsWith('fr') ? 'Mo' : 'MB';
  const n = new Intl.NumberFormat(lang, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  return `${n.format(bytes / 1e6)}\u00a0${unit}`;
}

/** True while the files come down and their size is known: the megabytes then stand alone. */
export function isDownloading(stage: string, download: Progress | null): download is Progress {
  return stage === 'started' && Boolean(download?.total);
}

/** A cached visit still spends ~0.9 s reading and decoding the files; a cold one takes far longer. */
export const REVEAL_AFTER_MS = 1200;

/** `active` held for `ms` without a break; drops back as soon as it stops. */
export function useHeldFor(active: boolean, ms: number): boolean {
  const [held, setHeld] = useState(false);
  useEffect(() => {
    if (!active) {
      setHeld(false);
      return;
    }
    const timer = setTimeout(() => setHeld(true), ms);
    return () => clearTimeout(timer);
  }, [active, ms]);
  return held;
}

/** A text must be readable: `value` shows for at least `ms` before the latest one replaces it, skipping any between. */
export function useMinShown<T>(value: T, ms: number): T {
  const [shown, setShown] = useState(value);
  const since = useRef(Date.now());
  useEffect(() => {
    if (value === shown) return;
    const timer = setTimeout(
      () => {
        since.current = Date.now();
        setShown(value);
      },
      Math.max(0, since.current + ms - Date.now()),
    );
    return () => clearTimeout(timer);
  }, [value, shown, ms]);
  return shown;
}
