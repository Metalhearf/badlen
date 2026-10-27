import { describe, it, expect } from 'vitest';
import { TIME_WINDOWS } from './domain.js';
import { windowStart, computeWindowChange } from './perf.js';

const NOW = new Date('2026-07-20T12:00:00Z');

describe('windowStart', () => {
  it('computes bounds relative to now', () => {
    expect(windowStart(NOW, 'ytd')).toEqual(new Date('2026-01-01T00:00:00Z'));
    expect(windowStart(NOW, '7d')).toEqual(new Date('2026-07-13T12:00:00Z'));
    expect(windowStart(NOW, '1y')).toEqual(new Date('2025-07-20T12:00:00Z'));
    expect(windowStart(NOW, 'all')).toBeNull();
  });

  // The long windows walk back in months like the others, so they clamp like the others
  // and a leap day lands on the 28th instead of rolling into March.
  it('walks the multi-year windows back in months', () => {
    expect(windowStart(NOW, '2y')).toEqual(new Date('2024-07-20T12:00:00Z'));
    expect(windowStart(NOW, '3y')).toEqual(new Date('2023-07-20T12:00:00Z'));
    expect(windowStart(NOW, '5y')).toEqual(new Date('2021-07-20T12:00:00Z'));
    expect(windowStart(new Date('2028-02-29T12:00:00Z'), '3y')).toEqual(
      new Date('2025-02-28T12:00:00Z'),
    );
  });

  // Every window answers, and only `all` answers with no bound: a window added to the
  // shared list without a case here would fall through and return undefined.
  it('answers for every window of the list', () => {
    for (const w of TIME_WINDOWS) {
      const start = windowStart(NOW, w);
      if (w === 'all') expect(start, w).toBeNull();
      else expect(start, w).toBeInstanceOf(Date);
    }
  });

  // The chips are read left to right as a period growing, and a reader pressing the one
  // to the right of another expects to see further back, never nearer. `ytd` is left out
  // because it is the only one whose length is a date rather than a duration: in January
  // it is shorter than the month beside it, which is what the word says and not a defect.
  it('orders the fixed-length windows from the shortest to the longest', () => {
    const fixed = TIME_WINDOWS.filter((w) => w !== 'all' && w !== 'ytd');
    const starts = fixed.map((w) => windowStart(NOW, w)!.getTime());
    expect(starts, fixed.join(' ')).toEqual([...starts].sort((a, b) => b - a));
  });
});

describe('computeWindowChange', () => {
  const points = [
    { date: '2026-01-01', value: '1000' },
    { date: '2026-07-01', value: '1200' },
    { date: '2026-07-19', value: '1500' },
  ];

  it('uses the last snapshot at or before the window start as baseline', () => {
    const ytd = computeWindowChange(points, 'ytd', NOW)!;
    expect(ytd.startValue).toBe('1000');
    expect(ytd.endValue).toBe('1500');
    expect(ytd.pct).toBe(50);
  });

  it('falls back to the first point when none precedes the window', () => {
    const all = computeWindowChange(points, 'all', NOW)!;
    expect(all.startValue).toBe('1000');
    expect(all.abs).toBe('500');
  });

  it('returns null on empty series', () => {
    expect(computeWindowChange([], '1m', NOW)).toBeNull();
  });
});

describe('windowStart: edge cases', () => {
  it('covers every offered window', () => {
    expect(windowStart(NOW, '24h')).toEqual(new Date('2026-07-19T12:00:00Z'));
    expect(windowStart(NOW, '1m')).toEqual(new Date('2026-06-20T12:00:00Z'));
    expect(windowStart(NOW, '3m')).toEqual(new Date('2026-04-20T12:00:00Z'));
  });

  it('starts the year-to-date window on the first day of the year, even on that day', () => {
    expect(windowStart(new Date('2026-01-01T09:00:00Z'), 'ytd')).toEqual(
      new Date('2026-01-01T00:00:00Z'),
    );
  });

  // Stepping a month back off a 31st lands in the following month unless the day is
  // clamped, because a 31 February does not exist: 31 March - 1 month reads 3 March.
  it('clamps to the last day of the month it lands in', () => {
    expect(windowStart(new Date('2026-03-31T12:00:00Z'), '1m')).toEqual(
      new Date('2026-02-28T12:00:00Z'),
    );
    expect(windowStart(new Date('2026-05-31T12:00:00Z'), '3m')).toEqual(
      new Date('2026-02-28T12:00:00Z'),
    );
    expect(windowStart(new Date('2028-02-29T12:00:00Z'), '1y')).toEqual(
      new Date('2027-02-28T12:00:00Z'),
    );
    // A leap February is reachable, and keeps its 29th.
    expect(windowStart(new Date('2028-03-31T12:00:00Z'), '1m')).toEqual(
      new Date('2028-02-29T12:00:00Z'),
    );
  });

  // Walked one day at a time over a whole year, because the days the overflow touches
  // are not the ones a reader guesses: not every 31st, and fewer of them in a leap year
  // than in an ordinary one. This one only asserts the clamp holds on all
  // 365; the test below names the days themselves.
  it('lands on the same day of the month for every day of a year', () => {
    for (const [w, months] of [
      ['1m', 1],
      ['3m', 3],
      ['1y', 12],
    ] as const) {
      for (let i = 0; i < 366; i++) {
        const now = new Date(Date.UTC(2026, 0, 1 + i, 12));
        if (now.getUTCFullYear() !== 2026) break;
        const start = windowStart(now, w)!;
        const monthsBack =
          (now.getUTCFullYear() - start.getUTCFullYear()) * 12 +
          now.getUTCMonth() -
          start.getUTCMonth();
        expect(monthsBack, `${w} from ${now.toISOString()}`).toBe(months);
        // Same day of the month, unless that day does not exist back there.
        const lastDay = new Date(
          Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 0),
        ).getUTCDate();
        expect(start.getUTCDate(), `${w} from ${now.toISOString()}`).toBe(
          Math.min(now.getUTCDate(), lastDay),
        );
      }
    }
  });

  // The exact days the unclamped walk lands late, replayed against the clamped one.
  // Named rather than counted, and asserted as a whole list, so the claim fails in
  // both directions: a day that stops overflowing drops out of it, and a day that starts
  // joins it. The count in monthsBefore's docblock is this list's length.
  it('names the days the unclamped walk landed late: nine in an ordinary year, eight in a leap one', () => {
    // The unclamped walk, kept alive only here: a day of the month that the target
    // month does not have rolls forward into the month after it.
    const rolledForward = (now: Date, months: number): Date => {
      const d = new Date(now.getTime());
      d.setUTCMonth(d.getUTCMonth() - months);
      return d;
    };
    const daysLandingLate = (year: number): string[] => {
      const days = new Set<string>();
      for (let i = 0; ; i++) {
        const now = new Date(Date.UTC(year, 0, 1 + i, 12));
        if (now.getUTCFullYear() !== year) break;
        for (const [w, months] of [
          ['1m', 1],
          ['3m', 3],
          ['1y', 12],
        ] as const) {
          if (rolledForward(now, months).getTime() !== windowStart(now, w)!.getTime()) {
            days.add(now.toISOString().slice(5, 10));
          }
        }
      }
      return [...days].sort();
    };
    // Not 31 January and not 31 August: both step back onto a month that has a 31st.
    expect(daysLandingLate(2026)).toEqual([
      '03-29',
      '03-30',
      '03-31',
      '05-29',
      '05-30',
      '05-31',
      '07-31',
      '10-31',
      '12-31',
    ]);
    // Fewer, not more: 29 February exists for 29 March and 29 May to land on, and the
    // only day it adds is 29 February, which has no counterpart a year back.
    expect(daysLandingLate(2028)).toEqual([
      '02-29',
      '03-30',
      '03-31',
      '05-30',
      '05-31',
      '07-31',
      '10-31',
      '12-31',
    ]);
  });

  it('leaves the day-based and year-to-date windows alone', () => {
    // Clamping is a calendar-month concern; these three never overflow.
    expect(windowStart(new Date('2026-03-31T12:00:00Z'), '24h')).toEqual(
      new Date('2026-03-30T12:00:00Z'),
    );
    expect(windowStart(new Date('2026-03-01T12:00:00Z'), '7d')).toEqual(
      new Date('2026-02-22T12:00:00Z'),
    );
    expect(windowStart(new Date('2026-03-31T12:00:00Z'), 'ytd')).toEqual(
      new Date('2026-01-01T00:00:00Z'),
    );
  });
});

describe('computeWindowChange: what the measure really covers', () => {
  // Two months of history, read on its last day: the chips longer than that all answer
  // over the same two months, which four words alone cannot tell apart.
  const young = [
    { date: '2026-07-09', value: '100000' },
    { date: '2026-08-05', value: '102000' },
    { date: '2026-09-07', value: '105000' },
  ];
  const today = new Date('2026-09-07T12:00:00Z');

  it('names the day a window longer than the history starts from', () => {
    for (const w of ['3m', 'ytd', '1y'] as const) {
      const change = computeWindowChange(young, w, today)!;
      expect(change.from, w).toBe('2026-07-09');
      expect(change.abs, w).toBe('5000');
    }
  });

  it('names no day when the window is covered', () => {
    const change = computeWindowChange(young, '1m', today)!;
    expect(change.from).toBeNull();
    expect(change.abs).toBe('3000');
  });

  it('names no day on `all`, which claims no period of its own', () => {
    expect(computeWindowChange(young, 'all', today)!.from).toBeNull();
  });

  it('says nothing of a baseline older than the window, which opens it rather than shortens it', () => {
    const change = computeWindowChange(
      [
        { date: '2026-05-01', value: '90000' },
        { date: '2026-09-07', value: '105000' },
      ],
      '3m',
      today,
    )!;
    expect(change.from).toBeNull();
    expect(change.startValue).toBe('90000');
  });
});

describe('computeWindowChange: edge cases', () => {
  it('sorts the series before reading its ends', () => {
    const change = computeWindowChange(
      [
        { date: '2026-07-01', value: '1200' },
        { date: '2026-01-01', value: '1000' },
      ],
      'all',
      NOW,
    )!;
    expect(change.startValue).toBe('1000');
    expect(change.endValue).toBe('1200');
    expect(change.pct).toBe(20);
  });

  it('reports a flat change on a single point', () => {
    const change = computeWindowChange([{ date: '2026-07-01', value: '1200' }], '7d', NOW)!;
    expect(change).toEqual({
      startValue: '1200',
      endValue: '1200',
      from: null,
      contributions: '0',
      abs: '0',
      invested: '1200',
      pct: 0,
    });
  });

  it('hands back the capital the ratio divided by, so two of them can be added', () => {
    // Modified Dietz adds over its two halves and over nothing else. A screen totalling a
    // column of returns needs the denominator each row used, and reconstructing it from
    // `abs / pct` loses exactly the rows that moved by nothing, which are still capital.
    const flat = computeWindowChange([{ date: '2026-07-01', value: '100000' }], 'ytd', NOW)!;
    const moved = computeWindowChange(
      [
        { date: '2026-01-01', value: '1000' },
        { date: '2026-07-01', value: '1200' },
      ],
      'ytd',
      NOW,
    )!;

    expect(flat.invested).toBe('100000');
    expect(moved.invested).toBe('1000');
    const grouped =
      ((Number(flat.abs) + Number(moved.abs)) / (Number(flat.invested) + Number(moved.invested))) *
      100;
    expect(grouped).toBeCloseTo(0.198, 3);
  });

  it('accepts Date objects and numbers as well as strings', () => {
    const change = computeWindowChange(
      [
        { date: new Date('2026-01-01T00:00:00Z'), value: 1000.5 },
        { date: new Date('2026-07-01T00:00:00Z'), value: 1200.25 },
      ],
      'all',
      NOW,
    )!;
    expect(change.abs).toBe('199.75');
  });

  it('keeps the absolute move but no ratio when the baseline is zero', () => {
    const change = computeWindowChange(
      [
        { date: '2026-01-01', value: '0' },
        { date: '2026-07-01', value: '500' },
      ],
      'ytd',
      NOW,
    )!;
    expect(change.abs).toBe('500');
    expect(change.pct).toBe(0);
  });

  // Net worth in the red: the euros gained and the ratio agree in sign, which
  // is what the dashboard shows side by side. Same convention as pctChange.
  it('reports a net worth in the red climbing as a gain in both euros and percent', () => {
    const change = computeWindowChange(
      [
        { date: '2026-01-01', value: '-1000' },
        { date: '2026-07-01', value: '-500' },
      ],
      'ytd',
      NOW,
    )!;
    expect(change.abs).toBe('500');
    expect(change.pct).toBe(50);
  });

  it('adds up to the cent over a series of cent-sized moves', () => {
    const change = computeWindowChange(
      [
        { date: '2026-01-01', value: '0.1' },
        { date: '2026-07-01', value: '0.3' },
      ],
      'ytd',
      NOW,
    )!;
    expect(change.abs).toBe('0.2');
    expect(change.pct).toBe(200);
  });

  it('takes the last of two points sharing one date as the end value', () => {
    const change = computeWindowChange(
      [
        { date: '2026-07-19', value: '1500' },
        { date: '2026-07-19', value: '1600' },
      ],
      'all',
      NOW,
    )!;
    expect(change.endValue).toBe('1600');
  });
});

/**
 * One reader's book: an invested bucket worth 72 410,25 on 1 January and 90 183,40 on
 * 6 August, into which they paid 4 220,50 on 5 February and 3 979,62 on 20 May. Counting
 * those two transfers as a gain reads +17 773,15 and +25 %, which is the answer this
 * fixture exists to rule out.
 *
 * The two contributions land at different points of the period on purpose. All three
 * conventions agree when everything is paid in on the first day, so a fixture built
 * that way proves nothing about which one is implemented.
 */
describe("computeWindowChange: the change does not count the reader's own deposits", () => {
  const NOW_YTD = new Date('2026-08-06T12:00:00Z');
  const points = [
    { date: '2026-01-01', value: '72410.25' },
    { date: '2026-05-20', value: '80000.00' },
    { date: '2026-08-06', value: '90183.40' },
  ];
  const deposits = [
    { date: '2026-02-05', amount: '4220.50' },
    { date: '2026-05-20', amount: '3979.62' },
  ];

  it("subtracts the period's deposits from the amount", () => {
    const change = computeWindowChange(points, 'ytd', NOW_YTD, deposits)!;
    // 90 183,40 - 72 410,25 = 17 773,15, of which 8 200,12 is the reader's own money.
    expect(change.startValue).toBe('72410.25');
    expect(change.endValue).toBe('90183.4');
    expect(change.contributions).toBe('8200.12');
    expect(change.abs).toBe('9573.03');
  });

  // Modified Dietz: each contribution weighted by the share of the period it was
  // there for. 4 220,50 landed 35 days into a 217-day period and counts for 182/217
  // of itself; 3 979,62 landed on day 139 and counts for 78/217. Average capital at
  // work: 72 410,25 + 4 970,24 = 77 380,49.
  it('states the gain against the average capital really invested', () => {
    const change = computeWindowChange(points, 'ytd', NOW_YTD, deposits)!;
    expect(change.pct).toBeCloseTo(12.3714, 4);
  });

  // The point of the fixture. Both rejected conventions are computable from the same
  // three numbers, and neither gives 12,37: dividing by the opening value alone reads
  // 13,22, because it credits two mid-year deposits with a whole year of return, and
  // dividing by the opening value plus the whole contributions reads 11,88, because it
  // charges a 20 May deposit for the seven months before it existed.
  it('gives a figure distinct from the two conventions set aside', () => {
    const { pct } = computeWindowChange(points, 'ytd', NOW_YTD, deposits)!;
    const gain = 9573.03;
    const overStart = (gain / 72410.25) * 100;
    const overStartPlusAll = (gain / (72410.25 + 8200.12)) * 100;
    expect(overStart).toBeCloseTo(13.2205, 4);
    expect(overStartPlusAll).toBeCloseTo(11.8757, 4);
    expect(pct).not.toBeCloseTo(overStart, 2);
    expect(pct).not.toBeCloseTo(overStartPlusAll, 2);
    // And it sits between them, which is the property it was chosen for.
    expect(pct).toBeGreaterThan(overStartPlusAll);
    expect(pct).toBeLessThan(overStart);
  });

  // A series nothing was paid into is left exactly as it is: same series, same window,
  // no flow, +17 773,15 over 72 410,25.
  it('leaves a period with no deposit exactly where it was', () => {
    const before = computeWindowChange(points, 'ytd', NOW_YTD)!;
    const withEmpty = computeWindowChange(points, 'ytd', NOW_YTD, [])!;
    expect(before.abs).toBe('17773.15');
    expect(before.pct).toBeCloseTo(24.5451, 4);
    expect(before.contributions).toBe('0');
    expect(withEmpty).toEqual(before);
  });

  // A withdrawal is the same arithmetic with the other sign: taking 4 000 out of a
  // book that ended 1 000 lower means the market made 3 000, not lost 1 000. And it
  // shrinks the capital at work for the rest of the period rather than growing it.
  it('counts a withdrawal with the opposite sign', () => {
    const change = computeWindowChange(
      [
        { date: '2026-01-01', value: '20000' },
        { date: '2026-08-06', value: '19000' },
      ],
      'ytd',
      NOW_YTD,
      [{ date: '2026-03-02', amount: '-4000' }],
    )!;
    expect(change.contributions).toBe('-4000');
    expect(change.abs).toBe('3000');
    // 60 days in, so 157/217 of the withdrawal is out of the working capital:
    // 20 000 - 4 000 * 157/217 = 17 105,99.
    const weighted = 20000 - 4000 * (157 / 217);
    expect(change.pct).toBeCloseTo((3000 / weighted) * 100, 4);
    expect(change.pct).toBeGreaterThan(0);
  });

  // Flows are read against the baseline point and the last point, never against the
  // window's nominal start: `startValue` is what the baseline was worth, and a
  // contribution outside that stretch is either already inside it or not yet in the
  // end value. One before the baseline, one after the last point, both ignored.
  it('ignores a movement outside the interval of the two points read', () => {
    const change = computeWindowChange(points, 'ytd', NOW_YTD, [
      { date: '2025-12-20', amount: '1000' },
      { date: '2026-01-01', amount: '900' },
      { date: '2026-02-05', amount: '4220.50' },
      { date: '2026-09-01', amount: '800' },
    ])!;
    expect(change.contributions).toBe('4220.5');
  });

  // Money and only money: the amounts are decimal strings end to end, so a
  // contribution of 0,1 plus one of 0,2 is 0,3 and not 0.30000000000000004.
  it('adds the deposits up without floating drift', () => {
    const change = computeWindowChange(
      [
        { date: '2026-01-01', value: '0' },
        { date: '2026-08-06', value: '0.3' },
      ],
      'ytd',
      NOW_YTD,
      [
        { date: '2026-02-01', amount: '0.1' },
        { date: '2026-03-01', amount: '0.2' },
      ],
    )!;
    expect(change.contributions).toBe('0.3');
    expect(change.abs).toBe('0');
  });
});
