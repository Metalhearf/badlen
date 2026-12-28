import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import i18n from '../../i18n';
import { installLocalStorage } from '../../test/localStorage';
import { installMatchMedia } from '../../test/matchMedia';
import { SIGNAL_KEYS, TIER_1_KEYS, achievementsFixture } from '../../test/achievements';
import type { AchievementsData } from '../../lib/achievements';
import { AchievementToasts, useQuietToasts } from './AchievementToasts';

installLocalStorage();
const media = installMatchMedia(false);

const { post } = await import('../../test/doubles/api');

beforeEach(() => {
  post.mockImplementation((_path: string, _body?: unknown) => Promise.resolve({ ok: true }));
});

let payload: AchievementsData = achievementsFixture();

const { stubAchievements } = await import('../../test/doubles/achievements');
stubAchievements(() => ({ data: payload, isLoading: false }));
/** The payload an account gets right after earning `keys`, none of them seen yet. */
const withUnseen = (keys: readonly string[], done: readonly string[] = keys) => {
  const data = achievementsFixture(done);
  return { ...data, unseen: [...keys] };
};

const mount = () =>
  render(
    <MemoryRouter>
      <AchievementToasts />
    </MemoryRouter>,
  );

describe('AchievementToasts', () => {
  beforeEach(async () => {
    post.mockClear();
    await i18n.changeLanguage('fr');
  });

  afterEach(cleanup);

  // B10: the recovery codes are read and copied right after the gesture that earns a tick.
  it('holds the card back while a screen asks for quiet, then shows it', async () => {
    function Codes() {
      useQuietToasts();
      return null;
    }
    payload = withUnseen(['account_created']);
    const view = render(
      <MemoryRouter>
        <Codes />
        <AchievementToasts />
      </MemoryRouter>,
    );
    await act(async () => {});
    expect(screen.queryByRole('button', { name: 'Fermer' })).toBeNull();
    view.rerender(
      <MemoryRouter>
        <AchievementToasts />
      </MemoryRouter>,
    );
    expect(screen.getByRole('button', { name: 'Fermer' })).toBeTruthy();
  });

  // L3: only the demonstration's course asks for quiet; a reader's own course does not.
  it('shows the card beside a screen that asks for quiet only on some readers', async () => {
    function Course() {
      useQuietToasts(false);
      return null;
    }
    payload = withUnseen(['account_created']);
    render(
      <MemoryRouter>
        <Course />
        <AchievementToasts />
      </MemoryRouter>,
    );
    await act(async () => {});
    expect(screen.getByRole('button', { name: 'Fermer' })).toBeTruthy();
  });

  // A completed tier arrives as one answer holding all seven criteria. One card per
  // criterion stacked seven of them down the corner and covered the page.
  it('groups a whole tier into a single card', async () => {
    payload = withUnseen(TIER_1_KEYS);
    await act(async () => void mount());
    expect(screen.getAllByRole('button', { name: 'Fermer' })).toHaveLength(1);
    expect(screen.getByText('Succès débloqués')).toBeTruthy();
    expect(screen.getByText('7 succès du palier « Découverte »')).toBeTruthy();
    expect(post).toHaveBeenCalledWith('/achievements/seen', { keys: [...TIER_1_KEYS] });
  });

  // Adding an account and giving it a value in the same sitting is the everyday
  // version of the burst: four criteria, one card.
  it('groups what an ordinary sitting earns at once', async () => {
    payload = withUnseen(['account_created', 'theme_picked', 'first_account', 'account_valued']);
    await act(async () => void mount());
    expect(screen.getAllByRole('button', { name: 'Fermer' })).toHaveLength(1);
    expect(screen.getByText('4 succès du palier « Découverte »')).toBeTruthy();
  });

  // Naming the one thing that just happened is more useful than counting it.
  it('names the criterion when only one unlocked', async () => {
    payload = withUnseen(['theme_picked']);
    await act(async () => void mount());
    expect(screen.getByText('Succès débloqué')).toBeTruthy();
    expect(screen.getByText('Choisir un thème')).toBeTruthy();
  });

  // Four cards covered 44 % of a phone: a read spanning tiers is still one card.
  it('keeps one card when a read spans two tiers, and counts without naming a tier', async () => {
    payload = withUnseen(['first_account', 'account_valued', 'three_accounts', 'tool_used']);
    await act(async () => void mount());
    expect(screen.getAllByRole('button', { name: 'Fermer' })).toHaveLength(1);
    expect(screen.getByText('4 succès')).toBeTruthy();
  });

  it('folds a later read into the card already up', async () => {
    payload = withUnseen(['theme_picked']);
    const { rerender } = mount();
    await act(async () => {});
    payload = withUnseen(['three_accounts']);
    await act(async () => {
      rerender(
        <MemoryRouter>
          <AchievementToasts />
        </MemoryRouter>,
      );
    });
    expect(screen.getAllByRole('button', { name: 'Fermer' })).toHaveLength(1);
    expect(screen.getByText('2 succès')).toBeTruthy();
  });

  it('renders nothing when there is nothing unseen', async () => {
    payload = achievementsFixture(TIER_1_KEYS);
    const { container } = mount();
    await act(async () => {});
    expect(container.innerHTML).toBe('');
    expect(post).not.toHaveBeenCalled();
  });

  // The last leg of the signal path: the report is stored, the read lists the key as
  // unseen, and a card has to name it. A key with no label in the `progress` bundle
  // would show its raw identifier here, which is the shape a signal added without its
  // wording takes on screen.
  it.each(SIGNAL_KEYS)('announces %s by its own name, in both languages', async (key) => {
    for (const lang of ['fr', 'en'] as const) {
      await act(() => i18n.changeLanguage(lang));
      // Read the expected wording only once that language is in. A language is a
      // fetch now, so asking for both up front read the one that had not arrived
      // and compared a raw key against a raw key.
      const label = i18n.getFixedT(lang, 'progress')(`items.${key}.label`);
      payload = withUnseen([key]);
      await act(async () => void mount());
      expect(label).not.toContain('items.');
      expect(screen.getByText(label)).toBeTruthy();
      cleanup();
    }
    await act(() => i18n.changeLanguage('fr'));
  });

  it('counts in the reader language', async () => {
    await act(() => i18n.changeLanguage('en'));
    payload = withUnseen(['first_account', 'account_valued']);
    await act(async () => void mount());
    expect(screen.getByText('Achievements unlocked')).toBeTruthy();
    expect(screen.getByText('2 achievements in "Discovery"')).toBeTruthy();
  });
});

// The card leaving on its own is the whole point of the bar under it: a notification
// nobody closes has to close itself. These four hold that path.
describe('AchievementToasts, the time a card is given', () => {
  const cards = () => screen.queryAllByRole('button', { name: 'Fermer' }).length;
  const bar = () =>
    (document.querySelector('[data-toast-timer] > span') as HTMLElement).style.width;

  beforeEach(async () => {
    post.mockClear();
    media.emit(false);
    await i18n.changeLanguage('fr');
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    cleanup();
  });

  it('runs its bar down and leaves at the end of it', async () => {
    payload = withUnseen(['theme_picked']);
    await act(async () => void mount());
    expect(bar()).toBe('100%');

    await act(async () => void vi.advanceTimersByTime(4000));
    expect(cards()).toBe(1);
    expect(Number.parseFloat(bar())).toBeGreaterThan(45);
    expect(Number.parseFloat(bar())).toBeLessThan(55);

    await act(async () => void vi.advanceTimersByTime(4100));
    expect(cards()).toBe(0);
  });

  it('holds the bar still under the pointer, and lets it go again', async () => {
    payload = withUnseen(['theme_picked']);
    await act(async () => void mount());
    const card = screen.getByRole('button', { name: 'Fermer' }).closest('div')!;

    await act(async () => void vi.advanceTimersByTime(4000));
    const held = bar();
    await act(async () => void fireEvent.mouseEnter(card));
    await act(async () => void vi.advanceTimersByTime(120000));
    expect(cards()).toBe(1);
    expect(bar()).toBe(held);

    await act(async () => void fireEvent.mouseLeave(card));
    await act(async () => void vi.advanceTimersByTime(9000));
    expect(cards()).toBe(0);
  });

  it('holds it still for the keyboard too', async () => {
    payload = withUnseen(['theme_picked']);
    await act(async () => void mount());
    const link = screen.getByRole('link');

    await act(async () => void fireEvent.focus(link));
    await act(async () => void vi.advanceTimersByTime(120000));
    expect(cards()).toBe(1);

    await act(async () => void fireEvent.blur(link));
    await act(async () => void vi.advanceTimersByTime(9000));
    expect(cards()).toBe(0);
  });

  it('closes on the button straight away, without waiting for the bar', async () => {
    payload = withUnseen(['theme_picked']);
    await act(async () => void mount());
    await act(async () => void fireEvent.click(screen.getByRole('button', { name: 'Fermer' })));
    expect(cards()).toBe(0);
  });

  // The bug this countdown was rebuilt for: dismissing a card by hand in the same breath
  // as another one arrives left the newcomer with no timer at all, for good.
  it('leaves on its own even when another card is dismissed as it arrives', async () => {
    payload = withUnseen(['theme_picked']);
    const { rerender } = mount();
    await act(async () => {});

    payload = withUnseen(['three_accounts']);
    await act(async () => {
      screen.getByRole('button', { name: 'Fermer' }).click();
      rerender(
        <MemoryRouter>
          <AchievementToasts />
        </MemoryRouter>,
      );
    });
    expect(cards()).toBe(1);

    await act(async () => void vi.advanceTimersByTime(9000));
    expect(cards()).toBe(0);
  });

  // A reader who refuses movement still needs to know the card is on its way out. The
  // bar keeps its meaning and drops the movement: it rests at a sixth at a time.
  it('moves the bar in steps when the reader refuses movement', async () => {
    media.emit(true);
    payload = withUnseen(['theme_picked']);
    await act(async () => void mount());

    await act(async () => void vi.advanceTimersByTime(3000));
    // jsdom 31 serializes a percentage to six significant digits: 4 / 6 * 100 reads 66.6667%.
    expect(bar()).toBe('66.6667%');
    await act(async () => void vi.advanceTimersByTime(500));
    expect(bar()).toBe('66.6667%');
    await act(async () => void vi.advanceTimersByTime(1000));
    expect(bar()).toBe(`${(3 / 6) * 100}%`);
  });

  // The remaining time is not news. A reader on a screen reader hears what was unlocked
  // and nothing about the clock, however often the bar moves inside the live region.
  it('keeps the countdown out of what is read aloud', async () => {
    payload = withUnseen(['theme_picked']);
    await act(async () => void mount());
    const timer = document.querySelector('[data-toast-timer]')!;
    expect(timer.getAttribute('aria-hidden')).toBe('true');
    expect(timer.textContent).toBe('');
    expect(screen.queryByRole('progressbar')).toBeNull();
  });
});
