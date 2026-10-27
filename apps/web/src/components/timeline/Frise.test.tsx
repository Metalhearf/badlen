import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import type { TimelineItem } from '@badlen/shared';
import { installLocalStorage } from '../../test/localStorage';
import { installMatchMedia } from '../../test/matchMedia';

installLocalStorage();

const { Frise } = await import('./Frise');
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

describe('Frise under a finger', () => {
  it('merges two points whose 40px hit areas would overlap on the 688px track', () => {
    // 1988 to 2027 is 39 years, so 1.9 years apart is 4.8% of the track: 34px.
    render(
      <Frise
        items={[
          moment('birth', 'family.birth', '1988-06-15'),
          moment('pacs', 'family.pacs', '1990-05-01'),
        ]}
        birthDate="1988-06-15"
        today="2026-10-27"
      />,
    );
    expect(screen.getByRole('button', { name: /2 événements/ })).toBeTruthy();
  });
});
