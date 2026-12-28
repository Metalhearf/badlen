import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import type { TimelineItem } from '@badlen/shared';
import { installLocalStorage } from '../test/localStorage';
import { stubElementRect } from '../test/rect';
import { overWindow } from '../lib/period';

installLocalStorage();
stubElementRect(640, 288);

const { NetWorthChartCard } = await import('./NetWorthChartCard');
const { PREF_LANG_KEY } = await import('../lib/preferences');
const i18n = (await import('../i18n')).default;

const car = {
  key: 'car',
  type: 'purchase.car',
  date: '2023-07-10',
  category: 'purchase',
  precision: 'month',
  approximate: false,
  end: null,
  endPrecision: null,
  ongoing: false,
  name: null,
  note: 'Second hand',
  age: null,
  source: 'stated',
  accountId: null,
  onCharts: true,
  hidden: false,
} as TimelineItem;

const chartData = [
  { date: '2023-06-01', value: 10000, incomplete: false },
  { date: '2023-08-01', value: 13419.23, incomplete: false },
  { date: '2023-12-01', value: 14000, incomplete: false },
];

function Harness({ mode }: { mode: 'net' | 'gross' }) {
  const [track, setTrack] = useState<HTMLDivElement | null>(null);
  const [active, setActive] = useState<number | null>(null);
  return (
    <NetWorthChartCard
      mode={mode}
      onModeChange={() => {}}
      netWorthValue="14000"
      changeAbs={4000}
      changePct={40}
      period={overWindow('all')}
      chartData={chartData}
      gradientId="t"
      chartHeightClass="h-72"
      markers={{
        counts: new Map([['purchase', 1]]),
        marks: [{ time: Date.UTC(2023, 6, 10), item: car, end: false }],
        shown: ['purchase'],
        setShown: () => {},
        open: false,
        setOpen: () => {},
        toggle: { current: null },
        track,
        setTrack,
        active,
        setActive,
      }}
    />
  );
}

async function openBubble(mode: 'net' | 'gross') {
  localStorage.setItem(PREF_LANG_KEY, 'fr');
  await i18n.changeLanguage('fr');
  render(<Harness mode={mode} />);
  const pill = await screen.findByRole('button', { name: /Achat d'une voiture|voiture/i });
  fireEvent.focus(pill);
  return pill.parentElement!.querySelector('[popover]') as HTMLElement;
}

beforeAll(() => {
  HTMLElement.prototype.showPopover ??= () => {};
  HTMLElement.prototype.hidePopover ??= () => {};
});
afterEach(cleanup);

describe('the bubble of a life-event marker on the net worth chart', () => {
  // The captain's ask: the space was badly used, the date was said twice (title and body).
  it('a marker bubble states its date once', async () => {
    const bubble = await openBubble('net');
    expect(bubble.textContent!.match(/juil\. 2023/g)).toHaveLength(1);
  });

  // The bug found while planning it: the raw view wrote "net" before a gross figure.
  it('the gross view labels its row with the gross name', async () => {
    const bubble = await openBubble('gross');
    expect(bubble.textContent).toContain(i18n.t('wealth:netWorth.gross'));
    expect(bubble.textContent).not.toContain(i18n.t('wealth:netWorth.net'));
  });
});
