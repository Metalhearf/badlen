import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import i18n from '../../i18n';
import { installLocalStorage } from '../../test/localStorage';
import { TIER_1_KEYS, achievementsFixture } from '../../test/achievements';
import type { AchievementsData } from '../../lib/achievements';
import { OnboardingCard } from './OnboardingCard';

installLocalStorage();

let payload: AchievementsData = achievementsFixture();

vi.mock('../../lib/achievements', async () => {
  const actual =
    await vi.importActual<typeof import('../../lib/achievements')>('../../lib/achievements');
  return { ...actual, useAchievements: () => ({ data: payload, isLoading: false }) };
});

const mount = () =>
  render(
    <MemoryRouter>
      <OnboardingCard />
    </MemoryRouter>,
  );

describe('OnboardingCard', () => {
  beforeEach(async () => {
    localStorage.clear();
    payload = achievementsFixture(['account_created', 'first_account', 'account_valued']);
    await act(() => i18n.changeLanguage('fr'));
  });

  afterEach(cleanup);

  // This is the fourth place the per-tier fraction lived, and the first one a
  // newcomer meets: the ring on the summary page held "3/7" in its middle.
  it('puts the tier mark in the ring, not the fraction', () => {
    const { container } = mount();
    expect(container.textContent).toContain('🌱');
    expect(container.textContent).not.toContain('3/7');
  });

  it('still lists the seven steps of tier 1', () => {
    mount();
    expect(screen.getByText('Créer ton compte')).toBeTruthy();
    expect(screen.getAllByRole('listitem')).toHaveLength(7);
  });

  it('renders nothing once tier 1 is complete', () => {
    payload = achievementsFixture(TIER_1_KEYS);
    const { container } = mount();
    expect(container.innerHTML).toBe('');
  });

  it('shows no fraction on an account that has done nothing', async () => {
    await act(() => i18n.changeLanguage('en'));
    payload = achievementsFixture(['account_created']);
    const { container } = mount();
    expect(container.textContent).toContain('🌱');
    expect(container.textContent).not.toContain('1/7');
    expect(screen.getByText('Discover Badlen')).toBeTruthy();
    await act(() => i18n.changeLanguage('fr'));
  });
});
