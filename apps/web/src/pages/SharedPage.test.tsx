import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import i18n from '../i18n';
import { installLocalStorage } from '../test/localStorage';
import { readerInZone } from '../test/timeZone';

installLocalStorage();

const { post, ApiError } = await import('../test/doubles/api');
const { SharedPage } = await import('./SharedPage');

const TOKEN = 'k3V9sZq1Yw0mQe7bT2uHcA8xLr5nPdJf4GiOoNyXvUE';
const label = (key: string) => i18n.t(`settings:${key}`);

/** What Bill's link carries in proportions mode: no figure in euros anywhere. */
const PROPORTIONS = {
  holder: 'Bill Lionnaire',
  until: '2027-01-28T10:00:00.000Z',
  mode: 'proportions',
  netWorth: {
    changePct: 4.5,
    curve: [
      { date: '2026-02-28', index: 100 },
      { date: '2026-12-28', index: 110.6 },
    ],
  },
  allocation: {
    slices: [
      { assetClass: 'real_estate', pct: 92.1 },
      { assetClass: 'cash', pct: 7.9 },
    ],
  },
};

let root: HTMLElement;
const mount = () =>
  act(async () => {
    root = render(<SharedPage />).container;
  });

describe('the page a share link opens', () => {
  beforeEach(async () => {
    post.mockReset();
    await act(() => i18n.changeLanguage('fr'));
    window.location.hash = `#${TOKEN}`;
  });
  afterEach(() => {
    cleanup();
    window.location.hash = '';
  });

  // The token after the # never reaches a server log; it travels once, in a body.
  it('posts the token from the address in the body, and asks search engines to stay away', async () => {
    post.mockResolvedValue(PROPORTIONS);
    await mount();

    expect(post).toHaveBeenCalledWith('/share-links/view', { token: TOKEN });
    expect(document.head.querySelector('meta[name="robots"]')?.getAttribute('content')).toBe(
      'noindex',
    );
    expect(root.textContent).toContain('Patrimoine de Bill Lionnaire');
    expect(root.textContent).toContain('28 janvier 2027');
    expect(root.textContent).toContain(label('sharedPage.proportions'));
    expect(root.textContent).not.toMatch(/€/);
  });

  it('shows the curve note only with a curve, and no spending section without a category', async () => {
    post.mockResolvedValue({
      ...PROPORTIONS,
      netWorth: { changePct: 0, curve: [{ date: '2026-12-30', index: 100 }] },
      spending: { categories: [] },
    });
    await mount();
    expect(root.textContent).toContain(label('sharedPage.netWorth'));
    expect(root.textContent).not.toContain(label('sharedPage.curveNote'));
    expect(root.textContent).not.toContain(label('sharedPage.spending'));
  });

  it('shows the curve note and the spending section when there is a curve and a category', async () => {
    post.mockResolvedValue({
      ...PROPORTIONS,
      spending: { categories: [{ category: 'Auto et moto', pct: 100 }] },
    });
    await mount();
    expect(root.textContent).toContain(label('sharedPage.curveNote'));
    expect(root.textContent).toContain(label('sharedPage.spending'));
  });

  it('removes its meta tags when it closes', async () => {
    post.mockResolvedValue(PROPORTIONS);
    await mount();
    cleanup();

    expect(document.head.querySelector('meta[name="robots"]')).toBeNull();
  });

  it('asks for the code first, then shows the charts once it is typed', async () => {
    post.mockImplementation(async (_path: string, body: unknown) =>
      (body as { code?: string }).code
        ? PROPORTIONS
        : { needsCode: true, holder: 'Bill Lionnaire', until: PROPORTIONS.until },
    );
    await mount();
    expect(root.querySelector('#share-code')).not.toBeNull();
    expect(root.textContent).not.toContain(label('sharedPage.allocation'));

    await act(async () => {
      const box = root.querySelector<HTMLInputElement>('#share-code')!;
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(
        box,
        '123456',
      );
      box.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () => root.querySelector('form')!.requestSubmit());

    expect(post).toHaveBeenLastCalledWith('/share-links/view', { token: TOKEN, code: '123456' });
    expect(root.textContent).toContain(label('sharedPage.allocation'));
  });

  it('says a wrong code is wrong, and an expired, revoked or unknown link no longer works', async () => {
    post.mockRejectedValue(new ApiError(401, 'Ce code n’ouvre pas la page.', {}));
    post.mockResolvedValueOnce({ needsCode: true, holder: 'Bill', until: PROPORTIONS.until });
    await mount();
    await act(async () => {
      const box = root.querySelector<HTMLInputElement>('#share-code')!;
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(
        box,
        '000000',
      );
      box.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () => root.querySelector('form')!.requestSubmit());
    expect(root.textContent).toContain(label('sharedPage.wrongCode'));

    cleanup();
    post.mockReset();
    post.mockRejectedValue(new ApiError(410, 'Gone', {}));
    await mount();
    expect(root.textContent).toContain(label('sharedPage.gone'));
    expect(root.textContent).not.toContain('Bill');
  });

  it('tells how many tries the wrong code left, from the answer', async () => {
    post.mockRejectedValue(new ApiError(401, 'Wrong', { triesLeft: 3 }));
    post.mockResolvedValueOnce({ needsCode: true, holder: 'Bill', until: PROPORTIONS.until });
    await mount();
    await act(async () => {
      const box = root.querySelector<HTMLInputElement>('#share-code')!;
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(
        box,
        '000000',
      );
      box.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () => root.querySelector('form')!.requestSubmit());

    expect(root.textContent).toContain('Il reste 3 essais.');
  });

  it('keeps the code form and says why when the failure is not a dead link', async () => {
    post.mockRejectedValue(new ApiError(429, 'Trop d’essais, réessayez demain.', {}));
    post.mockResolvedValueOnce({ needsCode: true, holder: 'Bill', until: PROPORTIONS.until });
    await mount();
    await act(async () => {
      const box = root.querySelector<HTMLInputElement>('#share-code')!;
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(
        box,
        '000000',
      );
      box.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () => root.querySelector('form')!.requestSubmit());

    expect(root.querySelector('#share-code')).not.toBeNull();
    expect(root.textContent).toContain('Trop d’essais');
    expect(root.textContent).not.toContain(label('sharedPage.gone'));
  });

  it('answers a dropped connection with the shared failure sentence, not a dead link', async () => {
    post.mockRejectedValue(new TypeError('Failed to fetch'));
    await mount();

    expect(root.textContent).not.toContain(label('sharedPage.gone'));
    expect(root.textContent).toContain(i18n.t('common:actionError'));
    expect(root.textContent).not.toContain('Failed to fetch');
  });

  // Last: `dateFormatter` keeps each formatter in the zone it was built in, New York for any test after this.
  describe('read in New York', () => {
    readerInZone('America/New_York');

    it("states the last day on the reader's clock, as the owner's list does", async () => {
      // 20:00 on 9 January in New York, already the 10th in UTC.
      post.mockResolvedValue({ ...PROPORTIONS, until: '2027-01-10T01:00:00.000Z' });
      await mount();
      expect(root.textContent).toContain("jusqu'au 9 janvier 2027");
    });
  });
});
