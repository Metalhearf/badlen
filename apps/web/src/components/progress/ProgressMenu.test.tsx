import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import i18n from '../../i18n';
import { installLocalStorage } from '../../test/localStorage';
import { ALL_KEYS, TIER_1_KEYS, achievementsFixture } from '../../test/achievements';
import type { AchievementsData } from '../../lib/achievements';
import { ProgressMenu } from './ProgressMenu';

installLocalStorage();

let payload: AchievementsData = achievementsFixture();

const { stubAchievements } = await import('../../test/doubles/achievements');
stubAchievements(() => ({ data: payload, isLoading: false }));
const mount = () =>
  render(
    <MemoryRouter>
      <button type="button">before</button>
      <ProgressMenu buttonClassName="" />
    </MemoryRouter>,
  );
const ring = () => screen.getByRole('button', { expanded: false });
const open = async () => {
  await act(async () => {
    fireEvent.click(ring());
  });
};

describe('ProgressMenu', () => {
  beforeEach(async () => {
    payload = achievementsFixture(['account_created', 'first_account']);
    await act(() => i18n.changeLanguage('fr'));
  });

  afterEach(cleanup);

  // The ring alone sits in the bar, so its name says what the arc and the mark draw.
  it('names the ring by the tier in progress and its share', () => {
    const { container } = mount();
    expect(ring().getAttribute('aria-label')).toBe('Progression, Découverte, 7 %');
    expect(container.querySelector('.lucide-sprout')).toBeTruthy();
    expect(container.textContent).toBe('before');
  });

  it('opens on the tier, the overall count and the steps left, each leading where it is done', async () => {
    mount();
    await open();
    const text = document.body.textContent!;
    expect(text).toContain('Progression · 7 %');
    expect(text).toContain('Découverte');
    expect(text).toContain('2 succès sur 27 au total');
    expect(text).toContain('Il vous reste');
    const steps = screen.getAllByRole('link', { name: /^Accéder à/ });
    expect(steps).toHaveLength(5);
    expect(screen.getByRole('link', { name: /Visiter la pyramide/ }).getAttribute('href')).toBe(
      '/apprendre/pyramide',
    );
    expect(screen.queryByText('Créer votre compte')).toBeNull();
    expect(screen.getByRole('link', { name: 'Voir la progression' }).getAttribute('href')).toBe(
      '/progression',
    );
  });

  // A phone shows four steps and counts the rest, so a long tier does not fill the screen.
  it('lists four steps on a phone and counts the others', async () => {
    payload = achievementsFixture([]);
    mount();
    await open();
    const rows = [...document.querySelectorAll('ul > li')];
    expect(rows).toHaveLength(7);
    expect(rows.map((r) => r.className.includes('max-md:hidden'))).toEqual([
      false,
      false,
      false,
      false,
      true,
      true,
      true,
    ]);
    expect(screen.getByText('et 3 autres, sur la page Progression').className).toContain(
      'md:hidden',
    );
  });

  it('closes on Escape and gives the focus back to the ring', async () => {
    mount();
    ring().focus();
    await act(async () => {
      fireEvent.keyDown(document.activeElement!, { key: 'ArrowDown' });
    });
    expect(document.activeElement?.tagName).toBe('A');
    await act(async () => {
      fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    });
    expect(ring().getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(ring());
  });

  it('closes when the browser dismisses it, and on following one of its links', async () => {
    mount();
    await open();
    const panel = document.querySelector('[popover="auto"]')!;
    await act(async () => {
      panel.dispatchEvent(Object.assign(new Event('toggle'), { newState: 'closed' }));
    });
    expect(ring().getAttribute('aria-expanded')).toBe('false');
    await open();
    await act(async () => {
      fireEvent.click(screen.getByRole('link', { name: 'Voir la progression' }));
    });
    expect(ring().getAttribute('aria-expanded')).toBe('false');
  });

  it('follows the tier in progress', () => {
    payload = achievementsFixture(TIER_1_KEYS);
    const { container } = mount();
    expect(ring().getAttribute('aria-label')).toBe('Progression, Prise en main, 26 %');
    expect(container.querySelector('.lucide-leaf')).toBeTruthy();
  });

  /* Audit finding: the menu said 29 % where the page said 7 %, one figure of the tier and
     the other of the whole path. The menu now reads the page's own. */
  it("shows the page's overall percentage and not the tier's own share", async () => {
    payload = achievementsFixture(['account_created', 'first_account']);
    mount();
    await open();
    expect(payload.pct).toBe(7);
    expect(document.body.textContent).toContain('Progression · 7 %');
  });

  /* Audit finding: an equipped reader stayed on the first tier for want of a theme. The
     theme is cosmetic: it counts in the share but does not hold the tier back. */
  it('moves on from a tier whose only missing step is a cosmetic one', () => {
    payload = achievementsFixture(TIER_1_KEYS.filter((k) => k !== 'theme_picked'));
    mount();
    expect(ring().getAttribute('aria-label')).toContain('Prise en main');
  });

  // Everything earned: the ring stays on the last tier, full, and nothing is left to list.
  it('holds on the last tier once everything is earned', async () => {
    payload = achievementsFixture(ALL_KEYS);
    const { container } = mount();
    expect(ring().getAttribute('aria-label')).toBe('Progression, Expert, 100 %');
    expect(container.querySelector('.lucide-trophy')).toBeTruthy();
    await open();
    expect(document.body.textContent).not.toContain('Il vous reste');
    expect(screen.getByRole('link', { name: 'Voir la progression' })).toBeTruthy();
  });

  // The space before the sign is French; English has none.
  it('speaks the reader language', async () => {
    await act(() => i18n.changeLanguage('en'));
    mount();
    expect(ring().getAttribute('aria-label')).toBe('Progress, Discovery, 7%');
    await open();
    expect(document.body.textContent).toContain('2 of 27 achievements in all');
    expect(document.body.textContent).toContain('Still to do');
  });
});
