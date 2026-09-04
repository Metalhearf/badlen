import { act, cleanup, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { afterEach, describe, expect, it } from 'vitest';
import { GHOST_DELAY_MS, GhostPage } from './GhostPage';
import { ChartFrame } from '../ChartFrame';

/**
 * What the skeleton mechanism promises, checked on a page of three lines rather than on
 * one of the real five: everything asserted here is a property of `GhostPage` itself, and
 * a real page would drag its charts, its translations and its router in to prove nothing
 * extra.
 *
 * The waits below are the real 200 ms threshold, awaited once each rather than polled for.
 * There is nothing to settle: the delay is a plain `setTimeout`, and what happens after it
 * is a render.
 */
afterEach(cleanup);

/** The sample answer this page's one query is served in a skeleton. */
const FIXTURE = { thing: { title: 'Patrimoine net' } };

const tick = (ms: number) =>
  act(async () => {
    await new Promise((r) => setTimeout(r, ms));
  });

/**
 * Past the 200 ms threshold and past the answer that follows it, in two `act` calls and
 * not one.
 *
 * One is not enough and the reason is worth writing down: React flushes what it queued at
 * the *end* of an `act`, so the skeleton's subtree only mounts as the first one closes,
 * and the query it starts there resolves on a microtask after that. A single 400 ms wait
 * therefore leaves the page reading "pending" for ever, which looks exactly like a broken
 * mechanism and is a property of the test. The second wait also covers the frame the word
 * wrapper takes to catch up with the text that arrived with the answer. Neither call is a
 * poll: both are one pass each.
 */
const settle = async () => {
  await tick(GHOST_DELAY_MS + 60);
  await tick(50);
};

/**
 * A page in the shape the five real ones are in: it asks for its data, and while that is
 * missing it renders itself inside a skeleton. The query never answers, which is the
 * wait being tested.
 */
function Page({
  fixture = FIXTURE,
  answer,
}: {
  fixture?: Record<string, unknown>;
  answer?: { title: string };
}) {
  const { data } = useQuery<{ title: string }>({
    queryKey: ['thing'],
    queryFn: () => (answer ? Promise.resolve(answer) : new Promise<never>(() => {})),
  });
  if (!data)
    return (
      <GhostPage fixture={fixture} label="Chargement de la page">
        <Page fixture={fixture} answer={answer} />
      </GhostPage>
    );
  if (!data.title) return <p>Aucune ligne pour l'instant</p>;
  return (
    <section>
      <h1>{data.title}</h1>
      <ChartFrame className="h-52" name="Patrimoine net">
        <div />
      </ChartFrame>
    </section>
  );
}

/**
 * Whether a skeleton was ever put into the page, asked of every insertion rather than of
 * the page at one instant.
 *
 * The instant is what made this file flaky. Reading the DOM straight after an answer was
 * sent means racing react-query, which hands an answer to React through a
 * `setTimeout(cb, 0)` of its own, scheduled only once the query's promise has settled --
 * that is, after a `setTimeout(cb, 0)` the test started in the same breath as `render`.
 * Which millisecond each of the two lands in is the machine's business, and it was the
 * wrong one on six of fifty local runs of this file. Five of twenty-five CI runs went
 * down the same way, this test and one in `DangerZone.test.tsx` between them.
 *
 * Watching for the insertion needs no timing at all, and proves more than the instant
 * did: not "no skeleton right now", but "no skeleton at any point", which is exactly the
 * promise the page makes.
 */
function watchForGhost(container: HTMLElement): () => boolean {
  const drew = (records: MutationRecord[]) =>
    records.some((record) =>
      [...record.addedNodes].some(
        (node) =>
          node instanceof HTMLElement && (node.matches('.ghost') || !!node.querySelector('.ghost')),
      ),
    );
  let seen = container.querySelector('.ghost') !== null;
  const observer = new MutationObserver((records) => {
    seen ||= drew(records);
  });
  observer.observe(container, { childList: true, subtree: true });
  return () => {
    seen ||= drew(observer.takeRecords());
    observer.disconnect();
    return seen;
  };
}

function mount(fixture?: Record<string, unknown>, answer?: { title: string }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <Page fixture={fixture} answer={answer} />
    </QueryClientProvider>,
  );
}

describe('GhostPage', () => {
  /**
   * The wait that is too short to draw. Nothing appears, so a route whose answer is
   * already in the cache lets the page the reader is leaving stand until the new one is
   * complete, which is better than any skeleton and is what four routes already do.
   */
  it('draws nothing at all before the delay, and says so to a screen reader from the start', () => {
    const { container } = mount();
    expect(screen.getByRole('status').textContent).toBe('Chargement de la page');
    expect(container.querySelector('.ghost')).toBeNull();
  });

  it('draws the page it stands for once the wait is real', async () => {
    const { container } = mount();
    await settle();

    const ghost = container.querySelector('.ghost')!;
    expect(ghost).not.toBeNull();
    // A picture of a page: its buttons lead nowhere and a tab must not land in one.
    expect(ghost.getAttribute('aria-hidden')).toBe('true');
    expect(ghost.hasAttribute('inert')).toBe(true);
    // The heading is drawn and is not in the accessibility tree; the sentence above is.
    expect(screen.queryByRole('heading')).toBeNull();
    expect(ghost.textContent).toContain('Patrimoine net');
  });

  /**
   * The bar is put on the text node and not on the element holding it. An `<h1>` fills
   * its line, so a background on the element does too, and two neighbouring table cells
   * merge into one slab; a span around the words is exactly as wide as the words.
   */
  it('wraps every word it draws, and only the words', async () => {
    const { container } = mount();
    await settle();

    const words = [...container.querySelectorAll('.ghost-word')];
    expect(words.map((w) => w.textContent)).toContain('Patrimoine net');
    expect(words.every((w) => w.parentElement?.classList.contains('ghost-word') === false)).toBe(
      true,
    );
  });

  /** recharts is not mounted at all in a skeleton: the box keeps its height and nothing else. */
  it('leaves a chart as its box', async () => {
    const { container } = mount();
    await settle();

    const box = container.querySelector('[data-ghost-block]')!;
    expect(box).not.toBeNull();
    expect(box.className).toBe('h-52');
    expect(box.querySelector('svg')).toBeNull();
  });

  /**
   * The drift case, and the one that decides whether this mechanism is safe to leave in
   * place: a fixture that has stopped answering one of the page's queries. The block sits
   * on its own loading state inside the skeleton, which here means a second `GhostPage`,
   * and that one renders nothing rather than a third. Degraded, not broken, and not a
   * render loop.
   */
  it('goes quiet rather than recursive when the fixture answers nothing', async () => {
    const { container } = mount({});
    await settle();

    expect(container.querySelectorAll('.ghost')).toHaveLength(1);
    expect(container.querySelector('.ghost')!.textContent).toBe('');
  });
  /**
   * A page that really has nothing to show says so, and says it straight away.
   *
   * The skeleton stands in for a wait and for nothing else: the moment an answer is in
   * hand, empty or not, the page decides for itself what to draw. What this rules out is a
   * reader with no data at all being shown a picture of a full page for a fifth of a
   * second before being told their account is empty.
   */
  it('never stands between an empty answer and the page that says so', async () => {
    const { container } = mount(FIXTURE, { title: '' });
    const drewAGhost = watchForGhost(container);
    // Past the threshold, so a skeleton that was ever going to be drawn has been drawn.
    await settle();

    expect(drewAGhost()).toBe(false);
    expect(container.textContent).toContain('Aucune ligne');
  });
});
