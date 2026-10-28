import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import i18n from '../../i18n';
import { installLocalStorage } from '../../test/localStorage';
import { TIER_1_KEYS, achievementsFixture } from '../../test/achievements';
import type { AchievementsData } from '../../lib/achievements';
import { OnboardingCard } from './OnboardingCard';

installLocalStorage();

let payload: AchievementsData = achievementsFixture();

const { stubAchievements } = await import('../../test/doubles/achievements');
stubAchievements(() => ({ data: payload, isLoading: false }));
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
    expect(container.querySelector('.lucide-sprout')).toBeTruthy();
    expect(container.textContent).not.toContain('3/7');
  });

  it('still lists the seven steps of tier 1', () => {
    mount();
    expect(screen.getByText('Créer votre compte')).toBeTruthy();
    expect(screen.getAllByRole('listitem')).toHaveLength(7);
  });

  /**
   * The three targets of the card, held at the 36px floor a thumb needs. Asked of the
   * rendered elements rather than of the file: `src/test/touchFloor.test.tsx` says why.
   */
  it('gives its dismiss, its steps and its call to action a thumb-sized target', () => {
    mount();
    const dismiss = screen.getByRole('button', { name: 'Masquer cette carte' });
    expect(dismiss.className.split(/\s+/)).toContain('pointer-coarse:min-h-9');
    expect(dismiss.className.split(/\s+/)).toContain('pointer-coarse:min-w-9');
    // Every step still to do is a link over the whole row, and so is the call to action.
    const links = screen.getAllByRole('link');
    expect(links.length).toBeGreaterThan(1);
    for (const link of links)
      expect(link.className.split(/\s+/)).toContain('pointer-coarse:min-h-9');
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
    expect(container.querySelector('.lucide-sprout')).toBeTruthy();
    expect(container.textContent).not.toContain('1/7');
    expect(screen.getByText('Discover Badlen')).toBeTruthy();
  });
});
