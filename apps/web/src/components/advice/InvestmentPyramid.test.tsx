import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { installLocalStorage } from '../../test/localStorage';

installLocalStorage();

await import('../learn/bundles');
const { InvestmentPyramid } = await import('./InvestmentPyramid');
const { PREF_LANG_KEY } = await import('../../lib/preferences');
const i18n = (await import('../../i18n')).default;

// Source: audit finding "The pyramid's order contradicts the course". The course teaches
// balance the flows, clear dear debt, build the reserve, then invest; the main residence is
// a service, not a foundation.
describe('the investment pyramid', () => {
  beforeAll(async () => {
    localStorage.setItem(PREF_LANG_KEY, 'fr');
    await i18n.changeLanguage('fr');
  });
  afterEach(cleanup);

  const renderPyramid = () =>
    render(
      <MemoryRouter>
        <InvestmentPyramid />
      </MemoryRouter>,
    );

  it('opens on the reserve and dear debt, the base the course starts from', () => {
    renderPyramid();
    expect(
      screen.getByRole('heading', { name: 'Réserve de précaution et dettes chères' }),
    ).toBeTruthy();
  });

  it('keeps the main residence out of the tiers, as a choice beside them', () => {
    const { container } = renderPyramid();
    const tiers = [...container.querySelectorAll('svg [role="button"]')].map((g) => g.textContent);
    expect(tiers).not.toContain('Résidence principale');

    fireEvent.click(screen.getByRole('button', { name: /Résidence principale/ }));
    expect(screen.getByRole('heading', { name: 'Résidence principale' })).toBeTruthy();
  });

  it('links the reserve to the lessons that teach it', () => {
    renderPyramid();
    expect(
      screen.getByRole('link', { name: /Ouvrir la leçon "La réserve de précaution"/ }),
    ).toBeTruthy();
    expect(
      screen.getByRole('link', { name: /Ouvrir la leçon "Dans quel ordre agir"/ }),
    ).toBeTruthy();
  });
});
