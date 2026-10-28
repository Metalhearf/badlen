import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import i18n from '../../i18n';
import { installLocalStorage } from '../../test/localStorage';
import { ALL_KEYS, TIER_1_KEYS, achievementsFixture } from '../../test/achievements';
import type { AchievementsData } from '../../lib/achievements';
import { ProgressBlock } from './ProgressBlock';

installLocalStorage();

let payload: AchievementsData = achievementsFixture();

const { stubAchievements } = await import('../../test/doubles/achievements');
stubAchievements(() => ({ data: payload, isLoading: false }));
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

  // The chip sits on every page of the app: the ring and its mark, the word that
  // says what the chip is about, the share done as a figure, and the tier name.
  // A second line reading "2/7 du palier 1" is not among them and must not come
  // back: it draws the ring again in words and names the tier twice.
  it('shows the ring, the label, the share done and the tier name', () => {
    const { container } = mount();
    expect(container.textContent).toBe('Progression29\u202f%Découverte');
    expect(container.querySelector('.lucide-sprout')).toBeTruthy();
    expect(container.textContent).not.toMatch(/\d+\s*\/\s*\d+/);
  });

  it('follows the tier in progress, still without a fraction', () => {
    payload = achievementsFixture(TIER_1_KEYS);
    const { container } = mount();
    expect(container.textContent).toBe('Progression0\u202f%Prise en main');
    expect(container.querySelector('.lucide-leaf')).toBeTruthy();
    expect(container.textContent).not.toMatch(/\d+\s*\/\s*\d+/);
  });

  // Everything earned: the chip stays on the last tier, and the figure agrees with
  // the full ring rather than contradicting it.
  it('holds on the last tier once everything is earned', () => {
    payload = achievementsFixture(ALL_KEYS);
    const { container } = mount();
    expect(container.textContent).toBe('Progression100\u202f%Expert');
    expect(container.querySelector('.lucide-trophy')).toBeTruthy();
    expect(container.querySelector('circle[stroke="var(--brand)"]')).toBeTruthy();
  });

  // Folded, the ring is the whole of the chip, so the name has to come from
  // somewhere: an `aria-label`, which is always there, and not the `title` this used
  // to carry, which drew the browser's own tooltip in the system font and named
  // nothing at all until a pointer rested on it. `AppLayout.railTips.test.tsx` holds
  // the other half, the card the sidebar draws that name in.
  it('collapses to the ring alone, and keeps its name without a native tooltip', () => {
    const { container } = mount(true);
    expect(container.textContent).toBe('');
    expect(container.querySelector('.lucide-sprout')).toBeTruthy();
    const link = screen.getByRole('link');
    expect(link.getAttribute('title')).toBeNull();
    expect(link.getAttribute('aria-label')).toBe('Progression');
    expect(screen.getByRole('link', { name: 'Progression' })).toBe(link);
  });

  // The label and the percentage follow the reader too, down to the space before
  // the sign that French keeps and English does not.
  it('names the tier in the reader language', async () => {
    await act(() => i18n.changeLanguage('en'));
    const { container } = mount();
    expect(container.textContent).toBe('Progress29%Discovery');
  });
});
