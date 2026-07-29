import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import i18n from '../../i18n';
import { installLocalStorage } from '../../test/localStorage';
import { ALL_KEYS, TIER_1_KEYS, achievementsFixture } from '../../test/achievements';
import type { AchievementsData } from '../../lib/achievements';
import { ProgressBlock } from './ProgressBlock';

installLocalStorage();

let payload: AchievementsData = achievementsFixture();

vi.mock('../../lib/achievements', async () => {
  const actual =
    await vi.importActual<typeof import('../../lib/achievements')>('../../lib/achievements');
  return { ...actual, useAchievements: () => ({ data: payload, isLoading: false }) };
});

const mount = (collapsed = false) =>
  render(
    <MemoryRouter>
      <ProgressBlock collapsed={collapsed} />
    </MemoryRouter>,
  );

describe('ProgressBlock', () => {
  beforeEach(async () => {
    payload = achievementsFixture(['account_created', 'first_account']);
    await act(() => i18n.changeLanguage('fr'));
  });

  afterEach(cleanup);

  // The chip sits on every page of the app. Its ring already draws how far along
  // the tier is, so the second line, "2/7 du palier 1", only repeated it.
  it('shows the ring and the tier name, and nothing else', () => {
    const { container } = mount();
    expect(container.textContent).toBe('🌱Découverte');
  });

  it('follows the tier in progress, still without a fraction', () => {
    payload = achievementsFixture(TIER_1_KEYS);
    const { container } = mount();
    expect(container.textContent).toBe('🌿Prise en main');
  });

  // Everything earned: the chip stays on the last tier, and there is no "4/4" left
  // to contradict the full ring.
  it('holds on the last tier once everything is earned', () => {
    payload = achievementsFixture(ALL_KEYS);
    const { container } = mount();
    expect(container.textContent).toBe('🏆Expert');
    expect(container.querySelector('circle[stroke="var(--brand)"]')).toBeTruthy();
  });

  it('collapses to the ring alone', () => {
    const { container } = mount(true);
    expect(container.textContent).toBe('🌱');
    expect(screen.getByRole('link').getAttribute('title')).toBe('Progression');
  });

  it('names the tier in the reader language', async () => {
    await act(() => i18n.changeLanguage('en'));
    const { container } = mount();
    expect(container.textContent).toBe('🌱Discovery');
    await act(() => i18n.changeLanguage('fr'));
  });
});
