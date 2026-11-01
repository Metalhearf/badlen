import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { QueryClientProvider } from '@tanstack/react-query';
import { installLocalStorage } from '../test/localStorage';
import { setDemoSession } from './demoSession';
import { resetCourseProgress } from './courseProgress';
import { queryClient } from './queryClient';
import {
  markAchievementsSeen,
  resetAchievements,
  signalAchievement,
  useAchievements,
  type AchievementsData,
} from './achievements';

installLocalStorage();

const { get, post, del } = await import('../test/doubles/api');

/**
 * Who is reading, said the way the application says it: `AuthProvider` publishes this
 * from its render, and a stubbed session never renders it.
 */
let demo = true;
const reading = (value: boolean) => {
  demo = value;
  setDemoSession(value);
};
const { stubSession } = await import('../test/doubles/auth');
stubSession(() => ({ user: { id: 'u1', isDemo: demo } }));
/** Two tiers, one earned: enough to watch a single tick land. */
const snapshot = (): AchievementsData => ({
  tiers: [
    {
      tier: 1,
      done: 1,
      total: 1,
      complete: true,
      open: true,
      achievements: [
        { key: 'account_created', tier: 1, done: true, unlockedAt: '2026-07-29T00:00:00.000Z' },
      ],
    },
    {
      tier: 2,
      done: 0,
      total: 2,
      complete: false,
      open: true,
      achievements: [
        { key: 'privacy_tried', tier: 2, done: false, unlockedAt: null },
        { key: 'theme_picked', tier: 2, done: false, unlockedAt: null },
      ],
    },
  ],
  reachedTier: 1,
  done: 1,
  total: 3,
  pct: 33,
  unseen: [],
});

/**
 * Reads nothing but `data`, exactly like the progress page and the sidebar block:
 * a change of query status alone must not be what makes the tick appear.
 */
function Probe() {
  const { data } = useAchievements();
  return (
    <>
      <span data-testid="done">{data ? String(data.done) : '-'}</span>
      {/* What the celebration card reads, and the only thing that decides whether it
          appears at all. */}
      <span data-testid="unseen">{data ? data.unseen.join(',') : '-'}</span>
    </>
  );
}

const mount = () =>
  render(
    <QueryClientProvider client={queryClient}>
      <Probe />
    </QueryClientProvider>,
  );

describe('useAchievements', () => {
  beforeEach(async () => {
    reading(true);
    localStorage.clear();
    queryClient.clear();
    get.mockReset();
    post.mockReset();
    del.mockReset();
    del.mockResolvedValue({ cleared: 0 });
    get.mockImplementation(() => Promise.resolve(snapshot()));
    // Module state outlives a test: the keys already reported, and the ticks still
    // owed a card. Starting the path over is what this module offers to clear both,
    // and a test inheriting either from the one before it proves nothing.
    await resetAchievements();
    // Whether the course sample is still ahead is read off the progress this worker's
    // earlier files left in memory, which clearing localStorage does not touch.
    await resetCourseProgress();
  });

  afterEach(() => {
    cleanup();
  });

  // The API stores nothing for the demo account, so trying privacy mode is kept
  // in the browser. Nothing else on the progress page moves when the amounts are
  // masked, so the tick has to show up on its own: folded in anywhere else it sits
  // there unseen until the next navigation or reload, which reads as an achievement
  // that never unlocks.
  it('ticks a signal for the demo account without asking, with nothing else re-rendering', async () => {
    mount();
    await waitFor(() => expect(screen.getByTestId('done').textContent).toBe('1'));

    signalAchievement('privacy_tried');

    await waitFor(() => expect(screen.getByTestId('done').textContent).toBe('2'));
  });

  /**
   * The other half of that tick, and the one the demonstration never had: the card in
   * the corner of the screen.
   *
   * `unseen` is computed by the API from the `UserAchievement` rows whose `seenAt` is
   * null, and the shared account has none and can have none. So its answer lists nothing
   * to celebrate whatever the visitor does, and the criterion they have just earned went
   * green in silence while every other account got a card for it.
   */
  it('lists what this visit has just earned as unseen, so the card can name it', async () => {
    mount();
    await waitFor(() => expect(screen.getByTestId('done').textContent).toBe('1'));
    expect(screen.getByTestId('unseen').textContent).toBe('');

    signalAchievement('privacy_tried');

    await waitFor(() => expect(screen.getByTestId('unseen').textContent).toBe('privacy_tried'));
  });

  // Announced once. The component's own memory covers a card only while it stays
  // mounted, and the answer is read again on every navigation.
  it('stops listing a tick the card has announced', async () => {
    mount();
    await waitFor(() => expect(screen.getByTestId('done').textContent).toBe('1'));

    signalAchievement('privacy_tried');
    await waitFor(() => expect(screen.getByTestId('unseen').textContent).toBe('privacy_tried'));
    markAchievementsSeen(['privacy_tried']);

    // The next read, brought about the way any other tick brings one about.
    signalAchievement('theme_picked');
    await waitFor(() => expect(screen.getByTestId('unseen').textContent).toBe('theme_picked'));
    expect(screen.getByTestId('done').textContent).toBe('3');
  });

  // B4: the course sample is the demo's from its first screen, not from the course's.
  it('ticks what the course sample earns before the course is first opened', async () => {
    const withCourse = snapshot();
    withCourse.tiers[1]!.achievements.push(
      { key: 'course_first_section', tier: 2, done: false, unlockedAt: null },
      { key: 'course_chapter_1', tier: 2, done: false, unlockedAt: null },
    );
    get.mockImplementation(() => Promise.resolve(withCourse));
    mount();

    await waitFor(() => expect(screen.getByTestId('done').textContent).toBe('3'));
    expect(screen.getByTestId('unseen').textContent).toBe('');

    cleanup();
    queryClient.clear();
    localStorage.setItem('badlen:course:seeded', '1');
    mount();
    await waitFor(() => expect(screen.getByTestId('done').textContent).toBe('1'));
  });

  /**
   * A reload is not an unlock. The ticks survive it, in `localStorage`, and the
   * congratulations must not: a visitor coming back to the tab would be congratulated
   * again for the whole visit, every time.
   */
  it('celebrates nothing on a page that only found earlier ticks stored', async () => {
    localStorage.setItem('badlen:demo:signals', JSON.stringify(['privacy_tried']));
    mount();

    await waitFor(() => expect(screen.getByTestId('done').textContent).toBe('2'));
    expect(screen.getByTestId('unseen').textContent).toBe('');
  });

  /**
   * The console of the account the project shows itself with.
   *
   * The API stores nothing for the demonstration, so both of these writes would be round
   * trips for nothing. The decision is taken before the request rather than caught after it, and the
   * ticks above prove the visitor still sees what they just did.
   */
  it('sends neither write for the demonstration', async () => {
    mount();
    await waitFor(() => expect(screen.getByTestId('done').textContent).toBe('1'));

    signalAchievement('privacy_tried');
    await waitFor(() => expect(screen.getByTestId('unseen').textContent).toBe('privacy_tried'));
    markAchievementsSeen(['privacy_tried']);

    expect(post).not.toHaveBeenCalled();
  });

  // The other half, and the half that breaks without anyone noticing: an ordinary
  // reader's ticks are the API's to keep, and silencing them here would leave a path
  // that never progresses across sessions.
  it('sends both writes for an ordinary reader', async () => {
    reading(false);
    post.mockResolvedValue({ ok: true });
    mount();
    await waitFor(() => expect(screen.getByTestId('done').textContent).toBe('1'));

    signalAchievement('privacy_tried');
    markAchievementsSeen(['privacy_tried']);

    await waitFor(() =>
      expect(post).toHaveBeenCalledWith('/achievements/signal', { key: 'privacy_tried' }),
    );
    expect(post).toHaveBeenCalledWith('/achievements/seen', { keys: ['privacy_tried'] });
  });

  it('ticks a signal the API accepted, from the answer itself', async () => {
    reading(false);
    post.mockResolvedValue({ ok: true });
    // What the API reports once the signal is recorded.
    get
      .mockImplementationOnce(() => Promise.resolve(snapshot()))
      .mockImplementation(() => {
        const data = snapshot();
        data.tiers[1]!.achievements[1]!.done = true;
        data.tiers[1]!.done = 1;
        data.done = 2;
        return Promise.resolve(data);
      });
    mount();
    await waitFor(() => expect(screen.getByTestId('done').textContent).toBe('1'));

    signalAchievement('theme_picked');

    await waitFor(() => expect(screen.getByTestId('done').textContent).toBe('2'));
  });
});
