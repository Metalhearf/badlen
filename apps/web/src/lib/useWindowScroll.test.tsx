import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { pageOf, useWindowScroll } from './useWindowScroll';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('pageOf', () => {
  it('leaves the tab out of a page with a tab bar, and only there', () => {
    expect(pageOf('/investissement/compte/a1/transactions')).toBe('/investissement/compte/a1');
    expect(pageOf('/investissement/compte/a1')).toBe('/investissement/compte/a1');
    expect(pageOf('/investissement/analyse')).toBe('/investissement');
    expect(pageOf('/operations')).toBe('/patrimoine');
    expect(pageOf('/apprendre/concepts')).toBe('/apprendre');
    expect(pageOf('/apprendre/revision')).toBe('/apprendre/revision');
    expect(pageOf('/apprendre/cours/bourse/1')).toBe('/apprendre/cours/bourse/1');
    expect(pageOf('/reglages/apparence')).toBe('/reglages/apparence');
  });
});

describe('useWindowScroll', () => {
  function setup() {
    let y = 0;
    vi.spyOn(window, 'scrollY', 'get').mockImplementation(() => y);
    const scrollTo = vi
      .spyOn(window, 'scrollTo')
      .mockImplementation(((_x: number, top: number) => void (y = top)) as typeof window.scrollTo);
    function Page() {
      useWindowScroll();
      return null;
    }
    const router = createMemoryRouter([{ path: '*', element: <Page /> }], {
      initialEntries: ['/budget'],
    });
    render(<RouterProvider router={router} />);
    const scrollBy = (top: number) => {
      y = top;
      window.dispatchEvent(new Event('scroll'));
    };
    return { router, scrollTo, scrollBy, y: () => y };
  }

  it('opens a new page at its top and brings Back to where the reader was', async () => {
    const { router, scrollBy, y } = setup();
    scrollBy(800);
    await act(() => router.navigate('/performance'));
    expect(y()).toBe(0);
    await act(() => router.navigate(-1));
    expect(y()).toBe(800);
  });

  it('stays put on a change of query, tab or anchor', async () => {
    const { router, scrollBy, scrollTo } = setup();
    scrollBy(500);
    scrollTo.mockClear();
    await act(() => router.navigate('/budget?periode=1y'));
    await act(() => router.navigate('/investissement/compte/a1'));
    scrollTo.mockClear();
    await act(() => router.navigate('/investissement/compte/a1/transactions'));
    await act(() => router.navigate('/objectifs#matelas'));
    expect(scrollTo).not.toHaveBeenCalled();
  });
});
