import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import type { TimeWindow } from '@badlen/shared';
import { installLocalStorage } from '../test/localStorage';

installLocalStorage();

const { NetWorthChartCard } = await import('./NetWorthChartCard');
const { computeWindowChange } = await import('@badlen/shared');
const { PREF_LANG_KEY } = await import('../lib/prefs');
const i18n = (await import('../i18n')).default;

/**
 * The sentence comes from i18next and the amount inside it from the stored language
 * preference, which is what `formatEur` reads. Both have to move together, or the
 * English test reads an English sentence around a French number.
 */
async function speak(locale: 'fr' | 'en') {
  localStorage.setItem(PREF_LANG_KEY, locale);
  await i18n.changeLanguage(locale);
}

/** recharts measures its box on mount; jsdom lays nothing out and has no observer. */
class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}
globalThis.ResizeObserver ??= ResizeObserverStub as never;

function card(changeContributions: number) {
  return (
    <NetWorthChartCard
      mode="net"
      onModeChange={() => {}}
      netWorthValue="105168.85"
      changeAbs={13069.43}
      changePct={14.8368}
      changeContributions={changeContributions}
      window="ytd"
      chartData={[{ date: '2026-01-01', value: 82089.3, incomplete: false }]}
      gradientId="t"
      chartHeightClass="h-72"
    />
  );
}

/**
 * The euros and the percentage beside them are the market's work and no longer the
 * reader's own transfers. That is not the pair they saw yesterday, so the card says
 * what came out of it: a figure that changes without saying why is a figure that
 * stops being believed.
 */
describe('NetWorthChartCard: the sentence under the variation', () => {
  beforeAll(async () => {
    await speak('fr');
  });
  afterEach(cleanup);

  it('names the amount of the contributions it excluded', () => {
    render(card(10010.12));
    // Whole euros: the amount is named inside a sentence, where cents are noise.
    // Intl separates the thousands with a narrow no-break space.
    expect(screen.getByText(/Hors vos versements de/).textContent).toMatch(
      /Hors vos versements de 10\s010\s€\./,
    );
  });

  it('speaks of withdrawals when the reader took money back out', () => {
    render(card(-4000));
    const note = screen.getByText(/Hors vos retraits de/);
    expect(note.textContent).toMatch(/Hors vos retraits de 4\s000\s€\./);
  });

  it('says nothing about a period with no movement', () => {
    render(card(0));
    expect(screen.queryByText(/Hors vos/)).toBeNull();
  });

  it('says it in English', async () => {
    await speak('en');
    try {
      render(card(10010.12));
      expect(screen.getByText(/Excluding your/).textContent).toBe(
        'Excluding your deposits of €10,010.',
      );
    } finally {
      await speak('fr');
    }
  });

  it('speaks in the quiet ink, and not in the alarm one', () => {
    render(card(10010.12));
    const note = screen.getByText(/Hors vos versements de/);
    expect(note.className).toContain('text-ink-soft');
    expect(note.getAttribute('role')).not.toBe('alert');
  });
});

/**
 * A reader whose history is younger than the chip they pressed -- every reader, in their
 * first year. The figures are right about the days they cover; the label has to be right
 * about which days those are, or a three-week move reads as a year of return.
 */
describe('NetWorthChartCard: which period the figures answer on', () => {
  beforeAll(async () => {
    await speak('fr');
  });
  afterEach(cleanup);

  // Three weeks, opened on 17 August.
  const history = [
    { date: '2026-08-17', value: '100000' },
    { date: '2026-09-07', value: '105000' },
  ];
  const today = new Date('2026-09-07T12:00:00Z');

  // Measured rather than typed in: the label and the figures beside it have to come out
  // of the same reading, or the test proves nothing about what the reader sees.
  function pressed(w: TimeWindow) {
    const change = computeWindowChange(history, w, today)!;
    return (
      <NetWorthChartCard
        mode="net"
        onModeChange={() => {}}
        netWorthValue="105000"
        changeAbs={Number(change.abs)}
        changePct={change.pct}
        changeFrom={change.from}
        window={w}
        chartData={history.map((p) => ({
          date: p.date,
          value: Number(p.value),
          incomplete: false,
        }))}
        gradientId="t"
        chartHeightClass="h-72"
      />
    );
  }

  it('names the day it really measures from under a chip the history cannot fill', () => {
    render(pressed('1y'));
    // The day, in whichever of the three formats the reader keeps.
    expect(screen.getByText(/^Variation depuis le /).textContent).toMatch(/17.*2026/);
    expect(screen.queryByText('Variation sur la période')).toBeNull();
  });

  it('says the same of every chip longer than the history', () => {
    for (const w of ['3m', 'ytd'] as const) {
      render(pressed(w));
      expect(screen.queryByText('Variation sur la période'), w).toBeNull();
      cleanup();
    }
  });

  it('keeps the plain label when the history covers the chip', () => {
    render(pressed('7d'));
    expect(screen.getByText('Variation sur la période')).toBeTruthy();
  });

  it('keeps saying "depuis le début" on `Tout`, which names no period of its own', () => {
    render(pressed('all'));
    expect(screen.getByText('Variation depuis le début')).toBeTruthy();
  });

  it('names the day in English too', async () => {
    await speak('en');
    try {
      render(pressed('1y'));
      expect(screen.getByText(/^Change since /).textContent).toMatch(/17.*2026/);
    } finally {
      await speak('fr');
    }
  });
});
