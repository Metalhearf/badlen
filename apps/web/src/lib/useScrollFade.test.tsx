import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { useScrollFade } from './useScrollFade';

/**
 * Which edge of a scroller is hiding something.
 *
 * The defect this answers is one a reader met on a laptop: the sidebar's list of places
 * is 649px tall and the shell leaves it 649px at 910px of window, so from 909px down the
 * last entry was below the fold, inside a scroller that hides its scrollbar, and the list
 * still ended on a section divider. Nothing on screen said there was more.
 *
 * jsdom lays nothing out, so every box here is 0 by 0 and the hook would always answer
 * "nothing hidden". The geometry is therefore written onto the node by hand, which is the
 * only part of the browser this hook reads: `scrollTop`, `clientHeight`, `scrollHeight`.
 * What a real browser proves instead — that the mask is drawn, and that the entry is whole
 * once the list is scrolled to its end — is measured in a browser, not here.
 */

function Probe() {
  const { ref, fade } = useScrollFade();
  return (
    <div data-testid="scroller" ref={ref} data-scroll-fade={fade}>
      <span>a list</span>
    </div>
  );
}

/** The three numbers the hook reads, since jsdom answers 0 to all of them. */
function layOut(el: HTMLElement, box: { scrollTop: number; client: number; scroll: number }) {
  el.scrollTop = box.scrollTop;
  Object.defineProperty(el, 'clientHeight', { value: box.client, configurable: true });
  Object.defineProperty(el, 'scrollHeight', { value: box.scroll, configurable: true });
}

function fadeAfter(box: { scrollTop: number; client: number; scroll: number }) {
  const { getByTestId } = render(<Probe />);
  const el = getByTestId('scroller');
  act(() => {
    layOut(el, box);
    fireEvent.scroll(el);
  });
  return el.getAttribute('data-scroll-fade');
}

afterEach(cleanup);

describe('useScrollFade', () => {
  it('fades nothing when the whole list is on screen', () => {
    expect(fadeAfter({ scrollTop: 0, client: 649, scroll: 649 })).toBe('none');
  });

  it('fades the bottom when the list is taller than its box', () => {
    expect(fadeAfter({ scrollTop: 0, client: 559, scroll: 649 })).toBe('bottom');
  });

  it('fades both edges in the middle of the list', () => {
    expect(fadeAfter({ scrollTop: 45, client: 559, scroll: 649 })).toBe('both');
  });

  it('fades only the top at the end of the list, so the last entry is at full ink', () => {
    expect(fadeAfter({ scrollTop: 90, client: 559, scroll: 649 })).toBe('top');
  });

  it('ignores the fraction of a pixel a scroller ends on', () => {
    // 559.5 of content in a 559 box: nothing is hidden that a reader could read, and
    // fading an edge for it would leave the last entry dimmed for ever.
    expect(fadeAfter({ scrollTop: 0, client: 559, scroll: 559.5 })).toBe('none');
  });
});
