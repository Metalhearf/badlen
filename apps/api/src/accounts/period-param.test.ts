// @vitest-environment node
// Nothing here renders, so nothing here needs a browser.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { BadRequestException } from '@nestjs/common';
import { TIME_WINDOWS, windowStart } from '@badlen/shared';
import { periodAsked } from './period-param';

const NOW = new Date('2026-10-13T10:00:00.000Z');

/** What the refusal said, once it is established that there was one. */
function refusalOf(call: () => unknown): string {
  const thrown = (() => {
    try {
      call();
      return null;
    } catch (e: unknown) {
      return e;
    }
  })();
  expect(thrown).toBeInstanceOf(BadRequestException);
  return (thrown as BadRequestException).message;
}

describe('periodAsked', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
  });
  afterEach(() => vi.useRealTimers());

  it('resolves every shortcut to its own start, and runs it to now', () => {
    for (const w of TIME_WINDOWS) {
      expect(periodAsked({ window: w }, '1y'), w).toEqual({
        window: w,
        start: windowStart(NOW, w),
        end: null,
      });
    }
    // Absent is not unknown: a request naming nothing asks for the route's default.
    expect(periodAsked({}, '3m')).toEqual({
      window: '3m',
      start: windowStart(NOW, '3m'),
      end: null,
    });
  });

  /**
   * The last day is inside the period. A bound at its midnight would drop a whole day of
   * the reader's history without saying so, and the day they typed is the day they meant.
   */
  it('resolves two days to the first and last instant of them', () => {
    expect(periodAsked({ from: '2026-03-12', to: '2026-08-04' }, '1y')).toEqual({
      window: null,
      start: new Date('2026-03-12T00:00:00.000Z'),
      end: new Date('2026-08-04T23:59:59.999Z'),
    });
    // One day is a period of one day, not an empty one.
    expect(periodAsked({ from: '2026-03-12', to: '2026-03-12' }, '1y').end).toEqual(
      new Date('2026-03-12T23:59:59.999Z'),
    );
  });

  it('refuses a window and two days together rather than preferring one', () => {
    expect(
      refusalOf(() => periodAsked({ window: '1y', from: '2026-03-12', to: '2026-08-04' }, '1y')),
    ).toBe('Une période se donne par une fenêtre ou par deux jours, jamais par les deux.');
  });

  it('refuses half a period, which names no period at all', () => {
    const halfRange = 'Une période donnée en jours porte ses deux bornes, « from » et « to ».';
    expect(refusalOf(() => periodAsked({ from: '2026-03-12' }, '1y'))).toBe(halfRange);
    expect(refusalOf(() => periodAsked({ to: '2026-08-04' }, '1y'))).toBe(halfRange);
  });

  it('names which of the two bounds it could not read', () => {
    expect(refusalOf(() => periodAsked({ from: '12/03/2026', to: '2026-08-04' }, '1y'))).toBe(
      "Le début de la période s'écrit au format AAAA-MM-JJ.",
    );
    // A day the calendar does not have is as unreadable as a word.
    expect(refusalOf(() => periodAsked({ from: '2026-02-31', to: '2026-08-04' }, '1y'))).toBe(
      "Le début de la période s'écrit au format AAAA-MM-JJ.",
    );
    expect(refusalOf(() => periodAsked({ from: '2026-03-12', to: 'hier' }, '1y'))).toBe(
      "La fin de la période s'écrit au format AAAA-MM-JJ.",
    );
  });

  // The same sentence the operations list refuses it with, because it is the same
  // mistake: a period whose end precedes its start holds no day at all.
  it('refuses a reversed period', () => {
    expect(refusalOf(() => periodAsked({ from: '2026-08-04', to: '2026-03-12' }, '1y'))).toBe(
      'La fin de la période précède son début',
    );
  });

  // An empty parameter is a parameter nobody typed, which is the reading `windowAsked`
  // already makes of `?window=`: a form that submits its boxes empty asks for the
  // default rather than meeting a refusal.
  it('reads an empty parameter as unspoken', () => {
    expect(periodAsked({ window: '', from: '', to: '' }, '7d').window).toBe('7d');
  });
});
