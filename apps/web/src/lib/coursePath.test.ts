// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { COURSE_LESSONS, COURSE_OUTLINE } from './courseOutline';
import { PATH_TRACKS, pathOrder, pathTracks } from './coursePath';

const card = (category: string, severity: string) => ({ category, severity });

describe('the path through the course', () => {
  // A lesson renamed or retired must not drop silently out of every reader's path.
  it('only names lessons the course has', () => {
    const ids = new Set(COURSE_OUTLINE.flatMap((c) => c.lessons));
    for (const [track, lessons] of Object.entries(PATH_TRACKS)) {
      for (const id of lessons) expect(ids, `${track}: ${id}`).toContain(id);
    }
  });

  it('starts from warnings, then remarks, and ignores what is fine', () => {
    const advice = [
      card('fees', 'info'),
      card('liquidity', 'warning'),
      card('diversification', 'good'),
      card('regularity', 'info'),
      card('fees', 'info'),
    ];
    expect(pathTracks(advice)).toEqual(['liquidity', 'fees', 'regularity']);
  });

  it('keeps at most three tracks and skips a category it has no lessons for', () => {
    const advice = ['score', 'crypto', 'tax', 'caps', 'fees'].map((c) => card(c, 'warning'));
    expect(pathTracks(advice)).toEqual(['crypto', 'tax', 'caps']);
  });

  it('puts the raised lessons first and still holds every lesson once', () => {
    const order = pathOrder(['liquidity', 'caps']);
    expect(order.slice(0, 5).map((l) => l.id)).toEqual(PATH_TRACKS.liquidity);
    // `livrets-d-abord` belongs to both tracks and comes once, with the first.
    expect(order.slice(5, 8).map((l) => l.id)).toEqual([
      'ordre-de-remplissage',
      'pea',
      'compte-titres',
    ]);
    expect(order.find((l) => l.id === 'livrets-d-abord')?.track).toBe('liquidity');
    expect(new Set(order.map((l) => l.id)).size).toBe(COURSE_LESSONS);
    expect(order).toHaveLength(COURSE_LESSONS);
    expect(order[8]).toEqual({ slug: 'arithmetique-du-long-terme', id: 'interets-composes' });
  });

  it('is the course in its own order when nothing is raised', () => {
    expect(pathOrder([]).map((l) => l.id)).toEqual(COURSE_OUTLINE.flatMap((c) => c.lessons));
  });
});
