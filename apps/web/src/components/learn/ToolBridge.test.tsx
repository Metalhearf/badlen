import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import i18n from '../../i18n';
import { conceptBridge, courseBridge, type Bridge } from './bridges';
import { ToolBridge } from './ToolBridge';
// Registers the `learn` namespace the bridge wording lives in.
import './bundles';

const renderBridge = (bridge: Bridge | undefined) =>
  render(
    <MemoryRouter>
      <ToolBridge bridge={bridge} />
    </MemoryRouter>,
  );

describe('ToolBridge', () => {
  beforeAll(async () => {
    await i18n.changeLanguage('fr');
  });

  afterEach(cleanup);

  it('renders one link per tool, pointing at the tool route', () => {
    const { container } = renderBridge(courseBridge('arithmetique-du-long-terme', 0));
    expect([...container.querySelectorAll('a')].map((a) => a.getAttribute('href'))).toEqual([
      '/outils/interets-composes',
      '/outils/regle-72',
    ]);
  });

  it('renders nothing for a passage that declares no bridge', () => {
    const { container } = renderBridge(undefined);
    expect(container.innerHTML).toBe('');
  });

  // The wording is the bridge's own, not part of the course text, so it has to
  // follow the reader's language like every other label on the page.
  it('labels its links in the reader language', async () => {
    renderBridge(conceptBridge(10));
    expect(screen.getByText('Essayer')).toBeTruthy();
    expect(screen.getByRole('link', { name: "Ouvrir l'outil Patrimoine futur" })).toBeTruthy();
    expect(screen.getByText("Objectif d'épargne")).toBeTruthy();

    cleanup();
    await act(() => i18n.changeLanguage('en'));
    // The `learn` namespace is fetched per language now, so switching starts a load
    // instead of finding the text already registered. Wait for it rather than
    // asserting inside the window where i18next is still falling back.
    await vi.waitFor(() => expect(i18n.hasResourceBundle('en', 'learn')).toBe(true));
    renderBridge(conceptBridge(10));
    expect(screen.getByText('Try it')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Open the Wealth simulator tool' })).toBeTruthy();
    expect(screen.getByText('Savings goal')).toBeTruthy();

    cleanup();
    await act(() => i18n.changeLanguage('fr'));
  });
});
