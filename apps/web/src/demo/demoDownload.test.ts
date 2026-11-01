// @vitest-environment node
import { describe, expect, it } from 'vitest';
import {
  expectedBytes,
  formatMegabytes,
  isDownloading,
  readCounting,
  sumProgress,
} from './demoDownload';

const body = (parts: string[], headers: Record<string, string> = {}) =>
  new Response(
    new ReadableStream({
      start(c) {
        parts.forEach((p) => c.enqueue(new TextEncoder().encode(p)));
        c.close();
      },
    }),
    { headers },
  );

describe('the demonstration download', () => {
  it('trusts Content-Length only when the body is not compressed', () => {
    expect(expectedBytes(body([], { 'content-length': '900' }), 1000)).toBe(900);
    expect(
      expectedBytes(body([], { 'content-length': '300', 'content-encoding': 'br' }), 1000),
    ).toBe(1000);
    expect(expectedBytes(body([]), 1000)).toBe(1000);
  });

  it('reads the whole body and reports every chunk', async () => {
    const seen: number[] = [];
    const bytes = await readCounting(body(['abc', 'de']), (n) => seen.push(n));
    expect(new TextDecoder().decode(bytes)).toBe('abcde');
    expect(seen).toEqual([3, 2]);
  });

  it('adds the files up against a whole total and never passes it', () => {
    const reports: { loaded: number; total: number }[] = [];
    const sum = sumProgress((p) => reports.push(p));
    sum.expect(60);
    sum.expect(40);
    sum.expect(-10); // a file that announced less than the build recorded
    sum.add(50);
    sum.add(70);
    expect(reports.at(-2)).toEqual({ loaded: 50, total: 90 });
    expect(reports.at(-1)).toEqual({ loaded: 90, total: 90 });
  });

  it('writes megabytes with one decimal and a no-break space, in the reader’s decimal mark', () => {
    expect(formatMegabytes(3_240_000, 'fr')).toBe('3,2\u00a0Mo');
    expect(formatMegabytes(13_400_000, 'en')).toBe('13.4\u00a0MB');
  });
});

describe('isDownloading', () => {
  it('is true only in the download stage once the total is known', () => {
    expect(isDownloading('started', { loaded: 9, total: 14 })).toBe(true);
    expect(isDownloading('started', { loaded: 0, total: 0 })).toBe(false);
    expect(isDownloading('started', null)).toBe(false);
    expect(isDownloading('preparing', { loaded: 14, total: 14 })).toBe(false);
  });
});
