import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import i18n from '../../i18n';
import { installLocalStorage } from '../../test/localStorage';
import { installMatchMedia } from '../../test/matchMedia';
import { Tools } from '../../pages/Tools';
import { TOOLS, TOOL_ALIASES, TOOL_FAMILIES } from './registry';
import toolsFr from '../../i18n/locales/fr/tools.json';
import toolsEn from '../../i18n/locales/en/tools.json';

installLocalStorage();
installMatchMedia();

/**
 * The rail of the simulators hub, as a list of eleven calculators filed under three
 * families, and the one address that used to be a calculator and is now a signpost.
 *
 * Three things are held here and nowhere else:
 *
 *  1. `TOOLS` is sorted by family. The hub writes a family's name above the first
 *     calculator whose predecessor is filed elsewhere, so a tool inserted in the middle
 *     of another family would make its own name appear twice in the rail, and the second
 *     heading would read as a fourth family.
 *  2. Each half of the property question is its own entry. They were one entry and a
 *     mode chip, which meant a reader scanning the rail could not see that borrowing
 *     capacity was among the calculators at all.
 *  3. `/outils/pret-immobilier` still answers. It is published - bookmarked, and written
 *     into the documentation site - and the fallback it would otherwise take lands on the
 *     wealth simulator, which has nothing to do with a loan.
 */

const read = (bundle: unknown, key: string): unknown =>
  key.split('.').reduce<unknown>((at, part) => (at as Record<string, unknown>)?.[part], bundle);

const mount = (at: string) =>
  render(
    <MemoryRouter initialEntries={[at]}>
      <Routes>
        <Route path="/outils/:slug" element={<Tools />} />
      </Routes>
    </MemoryRouter>,
  );

describe('the simulators registry', () => {
  afterEach(cleanup);

  it('declares each slug once', () => {
    const slugs = TOOLS.map((tool) => tool.slug);
    expect([...new Set(slugs)]).toEqual(slugs);
  });

  // `/outils` with no slug lands on this one (`App.tsx`), so it is the calculator a
  // newcomer meets. Grouping reordered the rail; it did not move the landing.
  it('opens on the wealth simulator', () => {
    expect(TOOLS[0]!.slug).toBe('simulateur-patrimoine');
  });

  it('carries the two halves of the property question as two entries', () => {
    const slugs = TOOLS.map((tool) => tool.slug);
    expect(slugs).toContain('mensualite-pret');
    expect(slugs).toContain('capacite-emprunt');
    // The entry they replace is gone from the rail and is not a calculator any more.
    expect(slugs).not.toContain('pret-immobilier');
  });

  it('files every calculator under a declared family, and leaves no family empty', () => {
    const declared = TOOL_FAMILIES.map((f) => f.key);
    for (const tool of TOOLS) expect(declared, tool.slug).toContain(tool.family);
    for (const family of declared) {
      expect(TOOLS.filter((tool) => tool.family === family).length, family).toBeGreaterThan(0);
    }
  });

  // Each family is one unbroken run, in the order `TOOL_FAMILIES` declares: the rail
  // writes one heading per run, so two runs of the same family would write its name
  // twice.
  it('is sorted by family, in the declared order', () => {
    const runs = TOOLS.map((tool) => tool.family).filter((f, i, all) => f !== all[i - 1]);
    expect(runs).toEqual(TOOL_FAMILIES.map((f) => f.key));
  });

  it('points every alias at a calculator that exists, and shadows none', () => {
    const slugs = TOOLS.map((tool) => tool.slug);
    expect(Object.keys(TOOL_ALIASES).length).toBeGreaterThan(0);
    for (const [from, to] of Object.entries(TOOL_ALIASES)) {
      expect(slugs, `${from} is still a calculator`).not.toContain(from);
      expect(slugs, `${from} points at ${to}`).toContain(to);
    }
  });

  it.each(['fr', 'en'])('names every entry and every family in %s', (lng) => {
    const bundle = lng === 'fr' ? toolsFr : toolsEn;
    for (const tool of TOOLS) {
      for (const key of [tool.labelKey, tool.titleKey, tool.descKey]) {
        expect(typeof read(bundle, key), `${lng}: ${key}`).toBe('string');
      }
    }
    for (const family of TOOL_FAMILIES) {
      expect(typeof read(bundle, family.labelKey), `${lng}: ${family.labelKey}`).toBe('string');
    }
  });
});

describe('the simulators hub', () => {
  beforeEach(async () => {
    await act(() => i18n.changeLanguage('fr'));
  });
  afterEach(cleanup);

  it('writes each family name once, over the first calculator filed under it', () => {
    mount('/outils/simulateur-patrimoine');
    const rail = screen.getByRole('tablist');
    const names = TOOL_FAMILIES.map((f) => i18n.t(f.labelKey, { ns: 'tools' }));
    // The names are not tabs and not part of the list a screen reader walks, so they
    // are read off the markup rather than through a role query.
    const written = [...rail.children]
      .filter((el) => el.getAttribute('role') === 'presentation')
      .map((el) => el.textContent);
    expect(written).toEqual(names);
  });

  it('leads each family with the first calculator the registry files under it', () => {
    mount('/outils/simulateur-patrimoine');
    const rail = screen.getByRole('tablist');
    const leads = [...rail.children]
      .map((el, i, all) =>
        all[i - 1]?.getAttribute('role') === 'presentation' ? el.getAttribute('id') : null,
      )
      .filter((id): id is string => id != null);
    const expected = TOOL_FAMILIES.map(
      (f) => `tab-${TOOLS.find((tool) => tool.family === f.key)!.slug}`,
    );
    expect(leads).toEqual(expected);
  });

  it('answers the address the mortgage calculator used to have', () => {
    mount('/outils/pret-immobilier');
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(
      toolsFr.registry.mortgage.title,
    );
  });

  // Only an address that never named a calculator falls back to the first entry: that
  // fallback is what would have swallowed the alias above.
  it('sends an address that never was a calculator to the first entry', () => {
    mount('/outils/pas-une-calculatrice');
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(toolsFr.registry.sim.title);
  });
});
