import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cleanup, render as rtlRender, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import type { ReactElement } from 'react';
import type { TimelineItem } from '@badlen/shared';
import { installLocalStorage } from '../../test/localStorage';
import { installMatchMedia } from '../../test/matchMedia';

// The card keeps its view in the address, so it needs a router around it.
const render = (ui: ReactElement) => rtlRender(ui, { wrapper: MemoryRouter });

installLocalStorage();

const { TimelineBand } = await import('./TimelineBand');
const i18n = (await import('../../i18n')).default;

const moment = (key: string, type: string, date: string) =>
  ({
    key,
    type,
    date,
    category: type.split('.')[0],
    precision: 'day',
    approximate: false,
    end: null,
    endPrecision: null,
    ongoing: false,
    name: null,
    note: null,
    age: null,
    source: 'stated',
    accountId: null,
    onCharts: true,
    hidden: false,
  }) as TimelineItem;

const before = globalThis.matchMedia;
beforeAll(async () => {
  installMatchMedia(true);
  await i18n.changeLanguage('fr');
});
afterAll(() => {
  cleanup();
  Object.defineProperty(globalThis, 'matchMedia', { value: before, configurable: true });
});

describe('TimelineBand under a finger', () => {
  it('merges two points whose 40px hit areas would overlap on the 688px track', () => {
    // 1988 to 2027 is 39 years, so 1.9 years apart is 4.8% of the track: 34px.
    render(
      <TimelineBand
        items={[
          moment('birth', 'family.birth', '1988-06-15'),
          moment('pacs', 'family.pacs', '1990-05-01'),
        ]}
        birthDate="1988-06-15"
        today="2026-10-27"
      />,
    );
    // Named by its whole span, not by its first date alone.
    expect(
      screen.getByRole('button', { name: '15 juin 1988 à 1 mai 1990\u202f: 2 événements' }),
    ).toBeTruthy();
  });

  it('names a point merging one day by that day alone', () => {
    cleanup();
    render(
      <TimelineBand
        items={[
          moment('birth', 'family.birth', '1988-06-15'),
          moment('pacs', 'family.pacs', '1988-06-15'),
        ]}
        birthDate="1988-06-15"
        today="2026-10-27"
      />,
    );
    expect(screen.getByRole('button', { name: '15 juin 1988\u202f: 2 événements' })).toBeTruthy();
  });
});
