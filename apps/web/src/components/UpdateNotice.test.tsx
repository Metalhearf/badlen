import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import i18n from '../i18n';
import { installLocalStorage } from '../test/localStorage';
import { APP_VERSION } from '../lib/version';

/**
 * The offer to reload after an update, and the four promises it makes.
 *
 * The maintainer's decision was to propose the reload and never force it, because this can
 * appear while somebody is typing an operation. So what is held here is not "a banner
 * appears": it is that it appears only when the server really is serving something else,
 * that it can be waved away, that waving it away is remembered for that version rather
 * than for that page, and that a check the server could not answer says nothing at all.
 *
 * `reloadToLatest` is the one thing replaced. jsdom has no navigation and no service
 * worker, and what matters here is that the button asks for the reload; what a reload
 * does about the worker's precache belongs to lib/version.ts.
 */

const { reloaded } = vi.hoisted(() => ({ reloaded: vi.fn() }));
vi.mock('../lib/version', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/version')>()),
  reloadToLatest: reloaded,
}));

const { UpdateNotice } = await import('./UpdateNotice');

/** What the server answers, or a refusal. */
function serving(version: string | null, { ok = true } = {}) {
  return vi.fn(async () =>
    version === null && !ok
      ? { ok: false, json: async () => ({}) }
      : { ok, json: async () => ({ version }) },
  );
}

beforeAll(async () => {
  await i18n.changeLanguage('fr');
});

beforeEach(() => {
  installLocalStorage();
  reloaded.mockClear();
});
afterEach(cleanup);

/** Mount it and let the check on mount settle. */
async function mount() {
  const view = render(<UpdateNotice />);
  await act(async () => {});
  return view;
}

const notice = () => screen.queryByText('Une nouvelle version est disponible.');

describe('the offer to reload', () => {
  it('says nothing while the server serves the build this page came from', async () => {
    vi.stubGlobal('fetch', serving(APP_VERSION));
    await mount();
    expect(notice()).toBeNull();
  });

  it('says nothing when the check itself could not be answered', async () => {
    // An instance behind an outage, or one that cannot read its own version file. Both
    // answer null, and announcing an update on the strength of a failed request is the
    // one mistake worse than staying quiet.
    vi.stubGlobal('fetch', serving(null, { ok: false }));
    await mount();
    expect(notice()).toBeNull();

    cleanup();
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new Error('network');
      }),
    );
    await mount();
    expect(notice()).toBeNull();
  });

  it('offers it, without taking the focus, once the server serves something else', async () => {
    vi.stubGlobal('fetch', serving('9.9.9'));
    await mount();

    const line = notice();
    expect(line).not.toBeNull();
    // Announced in the pause between the reader's own actions, not as the outcome of
    // something they just did, and nothing here is focused.
    expect(line?.closest('[role="status"]')).not.toBeNull();
    expect(document.activeElement).toBe(document.body);
    expect(screen.getByRole('button', { name: 'Recharger' })).not.toBeNull();
  });

  it('reloads when asked', async () => {
    vi.stubGlobal('fetch', serving('9.9.9'));
    await mount();

    fireEvent.click(screen.getByRole('button', { name: 'Recharger' }));
    expect(reloaded).toHaveBeenCalledOnce();
  });

  it('goes away when waved off, and stays away for that version on the next page', async () => {
    vi.stubGlobal('fetch', serving('9.9.9'));
    await mount();

    fireEvent.click(screen.getByRole('button', { name: 'Plus tard' }));
    expect(notice()).toBeNull();

    // The next tab, or the same one after a route change: the dismissal is remembered by
    // version, so the same news does not come back every half hour.
    cleanup();
    await mount();
    expect(notice()).toBeNull();
  });

  it('comes back for a version that is not the one that was waved off', async () => {
    vi.stubGlobal('fetch', serving('9.9.9'));
    await mount();
    fireEvent.click(screen.getByRole('button', { name: 'Plus tard' }));

    cleanup();
    vi.stubGlobal('fetch', serving('9.9.10'));
    await mount();
    expect(notice()).not.toBeNull();
  });

  it('asks again when the tab comes back to the foreground', async () => {
    // A self-hosted instance is updated rarely, so the interval between checks is long.
    // What makes the laptop reopened the next morning notice straight away is this.
    const fetched = serving(APP_VERSION);
    vi.stubGlobal('fetch', fetched);
    await mount();
    expect(fetched).toHaveBeenCalledOnce();

    vi.stubGlobal('fetch', serving('9.9.9'));
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    expect(notice()).not.toBeNull();
  });

  it('asks again on its own after half an hour, and stops once unmounted', async () => {
    vi.useFakeTimers();
    try {
      const fetched = serving(APP_VERSION);
      vi.stubGlobal('fetch', fetched);
      const { unmount } = render(<UpdateNotice />);
      await act(async () => {
        await vi.advanceTimersByTimeAsync(0);
      });
      expect(fetched).toHaveBeenCalledOnce();

      await act(async () => {
        await vi.advanceTimersByTimeAsync(30 * 60 * 1000);
      });
      expect(fetched).toHaveBeenCalledTimes(2);

      unmount();
      await act(async () => {
        await vi.advanceTimersByTimeAsync(60 * 60 * 1000);
      });
      expect(fetched).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });
});
