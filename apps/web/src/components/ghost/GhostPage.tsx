import {
  QueryClient,
  QueryClientProvider,
  useQueryClient,
  type DefaultError,
  type DefaultedQueryObserverOptions,
  type QueryKey,
  type QueryObserverOptions,
} from '@tanstack/react-query';
import {
  Component,
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  type ReactNode,
  type RefObject,
} from 'react';
import { HeldPrivacy } from '../../lib/privacy';
import { useDelayedFlag } from '../../lib/useDelayedFlag';

/**
 * The loading skeleton of a page: that page itself, mounted again against answers already
 * in hand, inside a container that takes the colour out of everything. A hand-drawn
 * skeleton drifts from the layout; this one cannot. What is maintained instead is one
 * sample-answer file per page under `fixtures/` (`node tools/ghost-fixtures.mjs`).
 *
 * Every call goes through `lib/api.ts`, so a pre-filled `QueryClientProvider` is enough.
 * `ChartFrame` asks `useInGhost()` to skip recharts; a card drawn as a `GhostBlock` asks
 * `useGhostBlock()`.
 *
 * The reader's own cached answers come first, by exact key, so the skeleton has their
 * shape; the fixture after. A card still waiting inside a real page draws itself from the
 * fixture handed down (`GhostFixtureProvider`, `GhostBlock`).
 *
 * A missing answer never rejects and never resolves: that block stays on its loading
 * state, so a stale fixture gets quieter rather than broken. Sample answers must be
 * plausible: zeroes would render the `EmptyState` welcome screens.
 */

/** Whether this subtree is already being rendered as a skeleton. */
const GhostContext = createContext(false);

/** True inside a skeleton, for the few places that must not do their real work there. */
export function useInGhost(): boolean {
  return useContext(GhostContext);
}

/**
 * How long a wait has to last before a skeleton is drawn: 200 ms, so a cached route draws
 * nothing and the previous page stays up. Lower than `useDelayedFlag`'s 600 ms, because
 * this replaces the whole page, whose alternative is a blank screen.
 */
export const GHOST_DELAY_MS = 200;

/** The sample answers of one page, keyed the way `fixtureKey` spells a query key. */
export type GhostFixture = Record<string, unknown>;

/**
 * The fixture entry a react-query key asks for: its first one or two segments, so
 * `['categories', 'summary', '1y']` and `['categories']` stay apart while a window, a
 * language or a filter changed at runtime still matches.
 */
function fixtureKey(key: readonly unknown[]): [string, string] {
  const seg = (i: number) => (typeof key[i] === 'string' ? (key[i] as string) : '');
  return [`${seg(0)}/${seg(1)}`, seg(0)];
}

/**
 * A query client that answers from what the app already holds, then from the fixture, and
 * waits for ever for anything else.
 *
 * It overrides `defaultQueryOptions` because every `useQuery` passes its own `queryFn`,
 * which beats a default; this is where react-query resolves them, so the fixture wins and
 * no request can leave the subtree. Retries, refetches and expiry are off.
 */
class GhostQueryClient extends QueryClient {
  constructor(private readonly ghost: { fixture: GhostFixture; known: QueryClient }) {
    super({
      defaultOptions: {
        queries: {
          retry: false,
          staleTime: Infinity,
          gcTime: Infinity,
          refetchOnMount: false,
          refetchOnWindowFocus: false,
          refetchOnReconnect: false,
        },
      },
    });
  }

  override defaultQueryOptions<
    TQueryFnData = unknown,
    TError = DefaultError,
    TData = TQueryFnData,
    TQueryData = TQueryFnData,
    TQueryKey extends QueryKey = QueryKey,
    TPageParam = never,
  >(
    options:
      | QueryObserverOptions<TQueryFnData, TError, TData, TQueryData, TQueryKey, TPageParam>
      | DefaultedQueryObserverOptions<TQueryFnData, TError, TData, TQueryData, TQueryKey>,
  ): DefaultedQueryObserverOptions<TQueryFnData, TError, TData, TQueryData, TQueryKey> {
    const resolved = super.defaultQueryOptions(options);
    const answer = answerFor(resolved.queryKey, this.ghost.fixture, this.ghost.known);
    // An infinite query holds pages; the fixture carries one.
    const infinite = 'getNextPageParam' in resolved;
    const seed =
      answer === undefined
        ? undefined
        : infinite
          ? {
              pages: [answer],
              pageParams: [(resolved as { initialPageParam?: unknown }).initialPageParam],
            }
          : answer;
    return {
      ...resolved,
      // As `initialData` too, so the first render already has it (one frame on a loading
      // state is the jump this removes). Not for an idle query, which has no data really.
      ...(seed !== undefined && resolved.enabled !== false
        ? { initialData: seed as TQueryData }
        : {}),
      // Never rejects: an error state would claim a failure that did not happen.
      queryFn: (() =>
        answer !== undefined
          ? Promise.resolve(answer)
          : new Promise<never>(() => {})) as unknown as typeof resolved.queryFn,
    };
  }
}

/**
 * The answer a skeleton gets for one query key: the exact key in the app's own cache, then
 * the fixture, else `undefined`.
 */
function answerFor(key: readonly unknown[], fixture: GhostFixture, known: QueryClient): unknown {
  const own = known.getQueryData(key);
  if (own !== undefined) return own;
  for (const k of fixtureKey(key)) if (k in fixture) return fixture[k];
  return undefined;
}

/**
 * iOS Safari mishandles `background-attachment: fixed`, which makes one wave cross the
 * whole page. `-webkit-touch-callout` exists only on iOS: a feature test, not a user-agent
 * string. `data-ghost-wave="offset"` forces the fallback for photographs.
 */
function needsOffsetFallback(): boolean {
  if (document.documentElement.dataset.ghostWave === 'offset') return true;
  return typeof CSS !== 'undefined' && CSS.supports('-webkit-touch-callout', 'none');
}

/**
 * Wraps every text node of the subtree in a `<span class="ghost-word">`: CSS cannot address
 * a text node. Greying leaf elements left mixed ones legible ("10,41 %" in green), and a
 * bar on an `<h1>` fills its line; a span is exactly as wide as its text.
 */
function paintWords(root: HTMLElement, withOffsets: boolean): void {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode: (node) => {
      const parent = node.parentElement;
      if (!node.nodeValue?.trim() || !parent) return NodeFilter.FILTER_REJECT;
      // SVG text is `fill: transparent` in the stylesheet: a <span> is invalid in an <svg>.
      if (parent.classList.contains('ghost-word') || parent.closest('svg'))
        return NodeFilter.FILTER_REJECT;
      return NodeFilter.FILTER_ACCEPT;
    },
  });
  const texts: Text[] = [];
  for (let n = walker.nextNode(); n; n = walker.nextNode()) texts.push(n as Text);
  for (const text of texts) {
    const span = document.createElement('span');
    span.className = 'ghost-word';
    text.replaceWith(span);
    span.append(text);
  }
  if (withOffsets) placeWave(root);
}

/**
 * The fallback wave: each block told where it sits, so its gradient is its slice of one
 * page-wide wave. Measured in one pass, so layout runs once.
 */
function placeWave(root: HTMLElement): void {
  const blocks = root.querySelectorAll<HTMLElement>('.ghost-word, [data-ghost-block]');
  const boxes = [...blocks].map((b) => b.getBoundingClientRect().left);
  blocks.forEach((block, i) => block.style.setProperty('--ghost-x', `${Math.round(boxes[i]!)}px`));
}

/**
 * Keeps every word under `root` wrapped while mounted: suspended children and late renders
 * would arrive legible. Each walk sees only unwrapped text; `takeRecords` drops the walk's
 * own edits. `key` re-runs it when the root mounts late.
 */
function usePaintedWords(root: RefObject<HTMLDivElement | null>, key: unknown): void {
  useEffect(() => {
    const node = root.current;
    if (!node) return;
    const withOffsets = needsOffsetFallback();
    if (withOffsets) node.dataset.ghostWave = 'offset';
    let frame = 0;
    const observer = new MutationObserver(() => {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        paintWords(node, withOffsets);
        observer.takeRecords();
      });
    });
    paintWords(node, withOffsets);
    observer.observe(node, { childList: true, subtree: true, characterData: true });
    const onResize = withOffsets ? () => placeWave(node) : null;
    if (onResize) window.addEventListener('resize', onResize);
    return () => {
      observer.disconnect();
      if (frame) cancelAnimationFrame(frame);
      if (onResize) window.removeEventListener('resize', onResize);
    };
  }, [root, key]);
}

/**
 * A picture that fails to draw draws nothing: own and sample answers meet in one subtree,
 * and a mixed pair must not put the route's error boundary up over a drawing.
 */
class GhostBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  override render() {
    return this.state.failed ? null : this.props.children;
  }
}

/** The fields that date a price, which every freshness mark reads against today. */
const PRICE_STAMPS = new Set(['asOf', 'priceAsOf', 'asOfByKind', 'priceAsOfByKind']);

/**
 * The same fixture with every price dated today: taken on a frozen day (`CLOCK` in
 * `tools/ghost-fixtures.mjs`), its prices aged until every curve carried the "prices not
 * refreshed" note. Only price stamps move; every other date is a history whose shape
 * matters.
 */
function withFreshPrices(value: unknown, today: string, stamp = false): unknown {
  if (Array.isArray(value)) return value.map((v) => withFreshPrices(v, today, stamp));
  if (value && typeof value === 'object')
    return Object.fromEntries(
      Object.entries(value).map(([k, v]) => [
        k,
        withFreshPrices(v, today, stamp || PRICE_STAMPS.has(k)),
      ]),
    );
  return stamp && typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) ? today : value;
}

/** The subtree of a skeleton: its own query client, and the flag that stops recursion. */
function GhostTree({ fixture, children }: { fixture: GhostFixture; children: ReactNode }) {
  const known = useQueryClient();
  const client = useMemo(() => {
    // In UTC, as `ageDays` counts.
    const today = new Date().toISOString().slice(0, 10);
    return new GhostQueryClient({
      fixture: withFreshPrices(fixture, today) as GhostFixture,
      known,
    });
  }, [fixture, known]);
  return (
    <GhostBoundary>
      <GhostContext.Provider value={true}>
        <QueryClientProvider client={client}>
          <HeldPrivacy>{children}</HeldPrivacy>
        </QueryClientProvider>
      </GhostContext.Provider>
    </GhostBoundary>
  );
}

/**
 * The real page, rendered without its data, under a sentence a screen reader hears from
 * the first frame. The drawing is `inert` and `aria-hidden`: its buttons lead nowhere.
 */
export function GhostPage({
  fixture,
  label,
  children,
}: {
  fixture: GhostFixture;
  label: string;
  children: ReactNode;
}) {
  const nested = useInGhost();
  const show = useDelayedFlag(true, GHOST_DELAY_MS);
  const root = useRef<HTMLDivElement>(null);
  usePaintedWords(root, show);

  // A nested skeleton gets nothing, or a fixture one key short would loop.
  if (nested) return null;

  return (
    <>
      <span role="status" className="sr-only">
        {label}
      </span>
      {show && (
        <div ref={root} className="ghost" aria-hidden inert>
          <GhostTree fixture={fixture}>{children}</GhostTree>
        </div>
      )}
    </>
  );
}

/** The fixture of the page a block sits in, for the blocks that answer after it. */
const FixtureContext = createContext<GhostFixture | null>(null);

/**
 * Hands a page's fixture down to the blocks of the real page that answer after it; inside
 * the skeleton every block is already drawn from it.
 */
export function GhostFixtureProvider({
  fixture,
  children,
}: {
  fixture: GhostFixture;
  children: ReactNode;
}) {
  return <FixtureContext.Provider value={fixture}>{children}</FixtureContext.Provider>;
}

/**
 * Whether a waiting block should draw itself as a `GhostBlock`: only below a handed-down
 * fixture, never inside a skeleton, where it falls back on its loading state.
 */
export function useGhostBlock(pending: boolean): boolean {
  const fixture = useContext(FixtureContext);
  const nested = useInGhost();
  return pending && fixture !== null && !nested;
}

/**
 * One block of an otherwise complete page, drawn as its own skeleton while its answer is
 * on the wire. Unlike a page it holds its place from the first frame, only hidden for the
 * delay, so its neighbours never move. `display: contents`, so it is the grid or flex item
 * the real card would have been.
 */
export function GhostBlock({ label, children }: { label: string; children: ReactNode }) {
  const fixture = useContext(FixtureContext) ?? {};
  const show = useDelayedFlag(true, GHOST_DELAY_MS);
  const root = useRef<HTMLDivElement>(null);
  usePaintedWords(root, null);
  return (
    <>
      <span role="status" className="sr-only">
        {label}
      </span>
      <div
        ref={root}
        className="ghost contents"
        aria-hidden
        inert
        style={show ? undefined : { visibility: 'hidden' }}
      >
        <GhostTree fixture={fixture}>{children}</GhostTree>
      </div>
    </>
  );
}
