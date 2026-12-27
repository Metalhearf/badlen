import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchJson, SOURCE_MAX_BODY_BYTES, SourceUnavailableError } from './http';

/**
 * Security audit of 26 December 2026, low finding: a source that streams without end inside
 * the timeout was buffered whole by `res.json()` in the one process every reader shares.
 */
afterEach(() => vi.unstubAllGlobals());

const URL_ = 'https://source.example/prices';

describe('reading a source answer', () => {
  it('parses an answer under the cap', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(new Response(JSON.stringify({ prices: [[1, 2.5]] }))),
    );
    expect(await fetchJson(URL_)).toEqual({ prices: [[1, 2.5]] });
  });

  it('stops reading an endless answer at the cap and reports it malformed', async () => {
    const chunk = new Uint8Array(1024 * 1024).fill(0x20);
    let produced = 0;
    let cancelled = false;
    const endless = new ReadableStream<Uint8Array>({
      pull(controller) {
        produced++;
        controller.enqueue(chunk);
      },
      cancel() {
        cancelled = true;
      },
    });
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(endless)));
    const err = await fetchJson(URL_).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(SourceUnavailableError);
    expect(err).toMatchObject({ reason: 'malformed' });
    expect(cancelled).toBe(true);
    // The cap in megabytes, plus the few chunks a stream pulls ahead of its reader.
    expect(produced).toBeLessThan(SOURCE_MAX_BODY_BYTES / chunk.byteLength + 4);
  });
});
