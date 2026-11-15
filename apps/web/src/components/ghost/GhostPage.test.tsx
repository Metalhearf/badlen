import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import {
  QueryClient,
  QueryClientProvider,
  useInfiniteQuery,
  useQuery,
} from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  GHOST_DELAY_MS,
  GhostBlock,
  GhostFixtureProvider,
  GhostPage,
  useGhostBlock,
} from './GhostPage';
import { ChartFrame } from '../ChartFrame';
import { partsData } from '../../lib/chartData';
import { Money, PrivacyProvider, usePrivacy } from '../../lib/privacy';
import { useTranslation } from 'react-i18next';
import { ThemeProvider, useTheme } from '../../theme/ThemeProvider';
import { clearPreferences } from '../../lib/preferences';
import i18n from '../../i18n';
import { installMatchMedia } from '../../test/matchMedia';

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
// The amounts switch and both of `ThemeProvider` are preferences, and the store holding
// them is one module for the whole worker: either side of a test, a value left there is
// another file's reader making choices for this one.
beforeEach(clearPreferences);
afterEach(clearPreferences);

// `ThemeProvider` asks the system for its appearance, and jsdom answers nothing.
installMatchMedia();

/** The sample answer this page's one query is served in a skeleton. */
const FIXTURE = { thing: { title: 'Patrimoine net' } };

const tick = (ms: number) =>
  act(async () => {
    await new Promise((r) => setTimeout(r, ms));
  });

/** The frame the word wrapper asked for, rather than an amount of time around it. */
const frame = () =>
  act(async () => {
    await new Promise((r) => requestAnimationFrame(() => r(undefined)));
  });

/**
 * Past the 200 ms threshold and past the answer that follows it, in two `act` calls and
 * not one.
 *
 * One is not enough and the reason is worth writing down: React flushes what it queued at
 * the *end* of an `act`, so the skeleton's subtree only mounts as the first one closes,
 * and the query it starts there resolves on a microtask after that. A single 400 ms wait
 * therefore leaves the page reading "pending" for ever, which looks exactly like a broken
 * mechanism and is a property of the test. The second wait is that frame: the word
 * wrapper catches up with the text that arrived with the answer inside a
 * `requestAnimationFrame`, so what is waited for is the frame it asked for, where a wait
 * of so many milliseconds is a bet on that frame being quicker than the wait. Neither
 * call is a poll: both are one pass each.
 */
const settle = async () => {
  await tick(GHOST_DELAY_MS + 60);
  await frame();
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
      <ChartFrame className="h-52" name="Patrimoine net" data={partsData([], ['Catégorie'])}>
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

  /**
   * The demonstration is not the reader. An answer the app already holds under the exact
   * key, the sidebar asked for the accounts and the progression before this page's code
   * was even in, is this reader's shape, and it wins over the sample one.
   */
  it("draws the reader's own answers where the app already holds them", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    client.setQueryData(['badge'], { label: 'Mes trois comptes' });
    const { container } = render(
      <QueryClientProvider client={client}>
        <PageWithBadge />
      </QueryClientProvider>,
    );
    await settle();

    const ghost = container.querySelector('.ghost')!;
    expect(ghost.textContent).toContain('Mes trois comptes');
    expect(ghost.textContent).not.toContain('Treize comptes');
    expect(ghost.textContent).toContain('Patrimoine net');
  });

  /**
   * A fixture is taken on a frozen day and read on every day after it. Its prices are
   * dated today when it is drawn, or every skeleton would grow the "prices not
   * refreshed" note the reader's own page does not have. Its history is left alone.
   */
  it('dates the sample prices today and leaves the sample history alone', async () => {
    const today = new Date().toISOString().slice(0, 10);
    const { container } = render(
      <QueryClientProvider client={new QueryClient()}>
        <GhostPage
          fixture={{
            quote: { asOfByKind: { etf: '2026-09-15' }, series: [{ date: '2026-09-15' }] },
          }}
          label="Chargement de la page"
        >
          <Quote />
        </GhostPage>
      </QueryClientProvider>,
    );
    await settle();

    expect(container.querySelector('.ghost')!.textContent).toBe(`${today} 2026-09-15`);
  });

  /**
   * The one switch a reader can reach while a skeleton is up.
   *
   * `paintWords` moves every text node into a `<span>` of its own after React has
   * committed it, so React's record of where a text node lives is already out of date.
   * `Money` renders a bare string when amounts are shown and a `<span>` when they are
   * hidden, so the toggle asks React to take that text node out of a parent it no longer
   * has: the DOM raises `NotFoundError`, `GhostBoundary` catches it, and the reader's
   * screen goes empty for the rest of the wait. The account menu offers the switch on
   * every screen, a skeleton included.
   */
  it('survives the amounts being hidden while it is on screen', async () => {
    const { container } = render(
      <PrivacyProvider>
        <QueryClientProvider client={new QueryClient()}>
          <Hide />
          <Amounts />
        </QueryClientProvider>
      </PrivacyProvider>,
    );
    await settle();
    expect(container.querySelector('.ghost')!.textContent).toContain('47 554,00 €');

    fireEvent.click(screen.getByRole('button', { name: 'Masquer' }));
    await frame();

    expect(container.querySelector('.ghost')!.textContent).toContain('47 554,00 €');
  });

  /**
   * An infinite query holds `{ pages, pageParams }` and not one answer, so a fixture
   * entry handed to it straight leaves `data.pages` undefined and `getNextPageParam`
   * throws on the first read. The operations list is the app's one infinite query, and
   * that is why its skeleton was an empty box.
   */
  it('seeds an infinite query with the fixture as its first page', async () => {
    const { container } = render(
      <QueryClientProvider client={new QueryClient()}>
        <Rows />
      </QueryClientProvider>,
    );
    await settle();

    expect(container.querySelector('.ghost')!.textContent).toContain('Cinéma');
  });

  /**
   * The same door, held shut against every global switch and not only against that one.
   *
   * `HeldPrivacy` closes the way in that `Money` opens, and `Money` is the only component
   * of the app that renders a bare string in one branch and an element in the other. The
   * defect is the class, not that component: a skeleton's text nodes have been moved into
   * spans of their own by then, so any context above a shape switch takes the page down
   * the day it changes, silently, since `GhostBoundary` swallows what the DOM raises. So
   * each switch is flipped against a painted skeleton, with a `removeChild` asked of the
   * wrong parent counted rather than left for an error boundary to eat.
   *
   * Adding a context above the routes means adding a line to `SWITCHES`.
   *
   * What this does not watch: the session and the address, whose change unmounts the
   * skeleton rather than redrawing it, and a shape switch in any component this page does
   * not itself draw.
   */
  it('survives every global switch a reader can reach while it is on screen', async () => {
    const watch = watchMisplacedRemovals();
    try {
      const { container } = render(
        <ThemeProvider>
          <PrivacyProvider>
            <QueryClientProvider client={new QueryClient()}>
              <Switches />
              <Contexts />
            </QueryClientProvider>
          </PrivacyProvider>
        </ThemeProvider>,
      );
      await settle();
      const ghost = () => container.querySelector('.ghost')!;
      expect(ghost().querySelectorAll('.ghost-word').length).toBeGreaterThan(0);

      for (const [name, flip] of SWITCHES) {
        await flip();
        await frame();
        expect(watch.misplaced, name).toEqual([]);
        expect(ghost().textContent, name).toContain('47 554,00 €');
      }

      // The switches reached the subtree rather than stopping at the page around it,
      // without which every line above would hold of a skeleton nothing had touched.
      expect(ghost().textContent).toContain('dark');
      expect(ghost().textContent).toContain('Loading…');
    } finally {
      watch.stop();
    }
  });

  /** A drawing that throws draws nothing, and the page around it stays up. */
  it('keeps a skeleton that fails to draw from taking the page down', async () => {
    const { container } = render(
      <QueryClientProvider client={new QueryClient()}>
        <p>Autour</p>
        <GhostPage fixture={FIXTURE} label="Chargement de la page">
          <Throws />
        </GhostPage>
      </QueryClientProvider>,
    );
    await settle();

    expect(container.textContent).toContain('Autour');
    expect(container.querySelector('.ghost')!.textContent).toBe('');
  });
});

/** Prints the one price stamp and the one history date it is answered. */
function Quote() {
  const { data } = useQuery<{ asOfByKind: { etf: string }; series: { date: string }[] }>({
    queryKey: ['quote'],
    queryFn: () => new Promise<never>(() => {}),
  });
  return <p>{data ? `${data.asOfByKind.etf} ${data.series[0]!.date}` : ''}</p>;
}

/** The switch as the account menu offers it: outside the skeleton, reachable throughout. */
function Hide() {
  const { toggle } = usePrivacy();
  return (
    <button type="button" onClick={toggle}>
      Masquer
    </button>
  );
}

/** A page whose skeleton draws an amount, which is what the switch changes the shape of. */
function Amounts() {
  const { data } = useQuery<{ title: string }>({
    queryKey: ['thing'],
    queryFn: () => new Promise<never>(() => {}),
  });
  if (!data)
    return (
      <GhostPage fixture={FIXTURE} label="Chargement de la page">
        <Amounts />
      </GhostPage>
    );
  return (
    <p>
      <Money>47 554,00 €</Money>
    </p>
  );
}

/** A page whose list is asked for a page at a time, the way the operations list is. */
function Rows() {
  const list = useInfiniteQuery<{ rows: { label: string }[]; total: number }>({
    queryKey: ['rows'],
    queryFn: () => new Promise<never>(() => {}),
    initialPageParam: '',
    getNextPageParam: () => undefined,
  });
  if (list.isLoading)
    return (
      <GhostPage
        fixture={{ rows: { rows: [{ label: 'Cinéma' }], total: 1 } }}
        label="Chargement des opérations"
      >
        <Rows />
      </GhostPage>
    );
  return <p>{list.data?.pages.flatMap((page) => page.rows.map((row) => row.label)).join(', ')}</p>;
}

/**
 * Every `removeChild` asked of a node the child does not hang from, which is what the DOM
 * raises `NotFoundError` on. Counted rather than caught: the real call still runs, so the
 * failure reads the same as in a browser, and an error boundary cannot hide it from here.
 */
function watchMisplacedRemovals(): { misplaced: string[]; stop: () => void } {
  const misplaced: string[] = [];
  const real = Node.prototype.removeChild;
  Node.prototype.removeChild = function <T extends Node>(this: Node, child: T): T {
    if (child.parentNode !== this) misplaced.push(child.textContent ?? '');
    return real.call(this, child) as T;
  };
  return {
    misplaced,
    stop: () => {
      Node.prototype.removeChild = real;
    },
  };
}

/** The switches the app keeps outside its pages: the account menu's, the settings' two. */
function Switches() {
  const { toggle } = usePrivacy();
  const { setMode, setSkin } = useTheme();
  return (
    <>
      <button type="button" onClick={toggle}>
        Masquer
      </button>
      <button type="button" onClick={() => setMode('dark')}>
        Sombre
      </button>
      <button type="button" onClick={() => setSkin('nord')}>
        Palette
      </button>
    </>
  );
}

/** Each of them, flipped the way a reader flips it. */
const SWITCHES: [string, () => Promise<void>][] = [
  [
    'the amounts',
    async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Masquer' }));
    },
  ],
  [
    'the appearance',
    async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Sombre' }));
    },
  ],
  [
    'the palette',
    async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Palette' }));
    },
  ],
  [
    'the language',
    () =>
      act(async () => {
        await i18n.changeLanguage('en');
      }),
  ],
];

/** A page whose skeleton draws one thing from each context the switches above change. */
function Contexts() {
  const { data } = useQuery<{ title: string }>({
    queryKey: ['thing'],
    queryFn: () => new Promise<never>(() => {}),
  });
  const { t } = useTranslation();
  const { theme } = useTheme();
  if (!data)
    return (
      <GhostPage fixture={FIXTURE} label="Chargement de la page">
        <Contexts />
      </GhostPage>
    );
  return (
    <p>
      <Money>47 554,00 €</Money> {t('loading')} {theme}
    </p>
  );
}

/** Throws on render, whatever it is given. */
function Throws(): never {
  throw new Error('a drawing that cannot be drawn');
}

/** A page with a second query, which the app may already have answered. */
function PageWithBadge() {
  const { data } = useQuery<{ title: string }>({
    queryKey: ['thing'],
    queryFn: () => new Promise<never>(() => {}),
  });
  const { data: badge } = useQuery<{ label: string }>({
    queryKey: ['badge'],
    queryFn: () => new Promise<never>(() => {}),
  });
  if (!data)
    return (
      <GhostPage
        fixture={{ ...FIXTURE, badge: { label: 'Treize comptes' } }}
        label="Chargement de la page"
      >
        <PageWithBadge />
      </GhostPage>
    );
  return (
    <section>
      <h1>{data.title}</h1>
      <p>{badge?.label}</p>
    </section>
  );
}

/**
 * A card of a page that is already up, waiting on an answer of its own: the shape the
 * dashboard's spending ring and the wealth screen's curve are in.
 */
function Card({ answer }: { answer?: { title: string } }) {
  const { data, isLoading } = useQuery<{ title: string }>({
    queryKey: ['card'],
    queryFn: () => (answer ? Promise.resolve(answer) : new Promise<never>(() => {})),
  });
  const asGhost = useGhostBlock(isLoading);
  if (asGhost)
    return (
      <GhostBlock label="Chargement de la carte">
        <Card answer={answer} />
      </GhostBlock>
    );
  if (!data) return <p>Chargement de la carte…</p>;
  return <h2>{data.title}</h2>;
}

function mountCard(withFixture: boolean) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const card = (
    <>
      <Card />
      <p>En dessous</p>
    </>
  );
  return render(
    <QueryClientProvider client={client}>
      {withFixture ? (
        <GhostFixtureProvider fixture={{ card: { title: 'Dépenses' } }}>
          {card}
        </GhostFixtureProvider>
      ) : (
        card
      )}
    </QueryClientProvider>,
  );
}

describe('GhostBlock', () => {
  /**
   * A block has neighbours. It is laid out from the very first render, with the sample
   * answer already in it, and only its visibility waits for the delay: drawing nothing
   * first would let the paragraph under it move up, then back down.
   */
  it('holds its place from the first frame and shows itself after the delay', async () => {
    const { container } = mountCard(true);

    const ghost = container.querySelector<HTMLElement>('.ghost')!;
    expect(ghost).not.toBeNull();
    expect(ghost.textContent).toContain('Dépenses');
    expect(ghost.style.visibility).toBe('hidden');
    expect(ghost.className).toContain('contents');
    expect(screen.getByRole('status').textContent).toBe('Chargement de la carte');

    await settle();
    expect(ghost.style.visibility).toBe('');
    expect(ghost.hasAttribute('inert')).toBe(true);
    expect(container.textContent).toContain('En dessous');
  });

  /** On a page that handed no fixture down, a block keeps the placeholder it always had. */
  it('leaves a block alone on a page that holds no fixture', () => {
    const { container } = mountCard(false);

    expect(container.querySelector('.ghost')).toBeNull();
    expect(container.textContent).toContain('Chargement de la carte…');
  });
});
