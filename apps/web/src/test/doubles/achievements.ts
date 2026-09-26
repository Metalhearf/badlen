import { afterEach, beforeEach, vi } from 'vitest';
import { onDoubleReload, onDoubleReset } from './registry';

/**
 * The one double of `lib/achievements`: everything real, and `useAchievements`
 * answering whatever the file under test hands `stubAchievements`. Four suites draw
 * the progression screens from a fixed payload rather than from a query.
 *
 * The real module is reached through a binding rather than re-exported, so a suite
 * staging a page load (`reloadModuleGraph()`) gets one: this module holds the whole of
 * what "at most once per page load" means, and a re-export would have frozen the first
 * copy of it for the run.
 */
const load = () =>
  vi.importActual<typeof import('../../lib/achievements')>('../../lib/achievements');

let actual = await load();

export const ACHIEVEMENTS_KEY = actual.ACHIEVEMENTS_KEY;
export const ACHIEVEMENT_LINKS = actual.ACHIEVEMENT_LINKS;
export const ONBOARDING_DISMISSED_KEY = actual.ONBOARDING_DISMISSED_KEY;

export const markAchievementsSeen: typeof actual.markAchievementsSeen = (...args) =>
  actual.markAchievementsSeen(...args);
export const movesDerivedCriterion: typeof actual.movesDerivedCriterion = (...args) =>
  actual.movesDerivedCriterion(...args);
export const rememberDemoAchievement: typeof actual.rememberDemoAchievement = (...args) =>
  actual.rememberDemoAchievement(...args);
export const resetAchievements: typeof actual.resetAchievements = (...args) =>
  actual.resetAchievements(...args);
export const signalAchievement: typeof actual.signalAchievement = (...args) =>
  actual.signalAchievement(...args);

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

onDoubleReload(async () => {
  actual = await load();
});
