import { afterEach, beforeEach, vi } from 'vitest';
import { onDoubleReset } from './registry';

/**
 * The one double of `lib/achievements`: everything real, and `useAchievements`
 * answering whatever the file under test hands `stubAchievements`. Four suites draw
 * the progression screens from a fixed payload rather than from a query.
 */
const actual =
  await vi.importActual<typeof import('../../lib/achievements')>('../../lib/achievements');

export const {
  ACHIEVEMENTS_KEY,
  ACHIEVEMENT_LINKS,
  ONBOARDING_DISMISSED_KEY,
  markAchievementsSeen,
  movesDerivedCriterion,
  rememberDemoAchievement,
  resetAchievements,
  signalAchievement,
} = actual;

type Answer = ReturnType<typeof actual.useAchievements>;

interface Store {
  answer: (() => Pick<Answer, 'data' | 'isLoading'>) | null;
}

declare global {
  var __badlenAchievementsDouble: Store | undefined;
}

const store: Store = (globalThis.__badlenAchievementsDouble ??= { answer: null });

export const useAchievements = (): Answer =>
  (store.answer?.() ?? actual.useAchievements()) as Answer;

/** What `useAchievements` answers, for the file that calls this and no other. */
export function stubAchievements(answer: () => Pick<Answer, 'data' | 'isLoading'>): void {
  store.answer = answer;
  beforeEach(() => {
    store.answer = answer;
  });
  afterEach(() => {
    store.answer = null;
  });
}

onDoubleReset(() => {
  store.answer = null;
});
