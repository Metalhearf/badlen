import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import i18n from '../../i18n';
import { installLocalStorage } from '../../test/localStorage';
import { SIGNAL_KEYS, TIER_1_KEYS, achievementsFixture } from '../../test/achievements';
import type { AchievementsData } from '../../lib/achievements';
import { AchievementToasts } from './AchievementToasts';

installLocalStorage();

vi.mock('../../lib/api', () => import('../../test/doubles/api'));
const { post } = await import('../../test/doubles/api');

beforeEach(() => {
  post.mockImplementation((_path: string, _body?: unknown) => Promise.resolve({ ok: true }));
});

let payload: AchievementsData = achievementsFixture();

vi.mock('../../lib/achievements', async () => {
  const actual =
    await vi.importActual<typeof import('../../lib/achievements')>('../../lib/achievements');
  return { ...actual, useAchievements: () => ({ data: payload, isLoading: false }) };
});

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

  // A completed tier arrives as one answer holding all seven criteria. One card per
  // criterion stacked seven of them down the corner and covered the page.
  it('groups a whole tier into a single card', async () => {
    payload = withUnseen(TIER_1_KEYS);
    await act(async () => void mount());
    expect(screen.getAllByRole('button', { name: 'Fermer' })).toHaveLength(1);
    expect(screen.getByText('Succès débloqués')).toBeTruthy();
    expect(screen.getByText('7 succès dans « Découverte »')).toBeTruthy();
    expect(post).toHaveBeenCalledWith('/achievements/seen', { keys: [...TIER_1_KEYS] });
  });

  // Adding an account and giving it a value in the same sitting is the everyday
  // version of the burst: four criteria, one card.
  it('groups what an ordinary sitting earns at once', async () => {
    payload = withUnseen(['account_created', 'theme_picked', 'first_account', 'account_valued']);
    await act(async () => void mount());
    expect(screen.getAllByRole('button', { name: 'Fermer' })).toHaveLength(1);
    expect(screen.getByText('4 succès dans « Découverte »')).toBeTruthy();
  });

  // Naming the one thing that just happened is more useful than counting it.
  it('names the criterion when only one unlocked', async () => {
    payload = withUnseen(['theme_picked']);
    await act(async () => void mount());
    expect(screen.getByText('Succès débloqué')).toBeTruthy();
    expect(screen.getByText('Choisir un thème')).toBeTruthy();
  });

  it('keeps one card per tier when a read spans two', async () => {
    payload = withUnseen(['first_account', 'account_valued', 'three_accounts', 'tool_used']);
    await act(async () => void mount());
    expect(screen.getAllByRole('button', { name: 'Fermer' })).toHaveLength(2);
    expect(screen.getByText('2 succès dans « Découverte »')).toBeTruthy();
    expect(screen.getByText('2 succès dans « Prise en main »')).toBeTruthy();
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
    await act(() => i18n.changeLanguage('fr'));
  });
});
