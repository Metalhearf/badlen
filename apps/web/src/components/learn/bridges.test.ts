// @vitest-environment node
// Nothing here renders, so nothing here needs a browser. Building one costs about a
// second and a half per file on a busy machine and buys this file nothing.
import { describe, expect, it } from 'vitest';
import { TOOLS } from '../tools/registry';
import {
  bridgeTools,
  conceptBridge,
  courseBridge,
  CONCEPT_BRIDGES,
  COURSE_BRIDGES,
  type Bridge,
} from './bridges';
import courseFr from '../../i18n/locales/fr/course.json';
import courseEn from '../../i18n/locales/en/course.json';
import learnFr from '../../i18n/locales/fr/learn.json';
import learnEn from '../../i18n/locales/en/learn.json';

const LOCALES = [
  { lng: 'fr', course: courseFr, learn: learnFr, anchorAt: 0 },
  { lng: 'en', course: courseEn, learn: learnEn, anchorAt: 1 },
] as const;

const sectionTitle = (course: typeof courseFr, chapterSlug: string, index: number) =>
  course.chapters.find((c) => c.slug === chapterSlug)?.sections[index]?.title;

describe('learn to simulator bridges', () => {
  // The guard the mechanism exists for: a slug typo must not be able to ship.
  it('only names tools that exist in the registry', () => {
    const slugs = new Set(TOOLS.map((tool) => tool.slug));
    const bridges: Bridge[] = [...Object.values(COURSE_BRIDGES), ...Object.values(CONCEPT_BRIDGES)];
    expect(bridges.length).toBeGreaterThan(0);
    for (const bridge of bridges) {
      for (const slug of bridge.tools) {
        expect(slugs, `${bridge.anchor[0]} points at an unknown tool "${slug}"`).toContain(slug);
      }
    }
  });

  it('resolves a bridge to its registry entries, in declared order', () => {
    expect(bridgeTools(courseBridge('arithmetique-du-long-terme', 0)).map((t) => t.slug)).toEqual([
      'interets-composes',
      'regle-72',
    ]);
    expect(bridgeTools(conceptBridge(10)).map((t) => t.slug)).toEqual([
      'simulateur-patrimoine',
      'objectif-epargne',
    ]);
  });

  it('resolves to nothing for a passage that declares no bridge', () => {
    expect(courseBridge('arithmetique-du-long-terme', 3)).toBeUndefined();
    expect(conceptBridge(1)).toBeUndefined();
    expect(bridgeTools(undefined)).toEqual([]);
  });

  // Belt to the registry test's braces: even if a bad slug reached the map, the
  // renderer drops it instead of producing a link to a route that 404s.
  it('drops an unknown slug rather than rendering a dead link', () => {
    const bridge: Bridge = { tools: ['regle-72', 'no-such-tool'], anchor: ['x', 'x'] };
    expect(bridgeTools(bridge).map((t) => t.slug)).toEqual(['regle-72']);
  });

  // Keys are positional, so a reordered, inserted or retitled passage has to fail
  // here rather than move a link onto its neighbour.
  it('keys still point at the passage each bridge was written for', () => {
    for (const { lng, course, anchorAt } of LOCALES) {
      for (const [key, bridge] of Object.entries(COURSE_BRIDGES)) {
        const [chapterSlug, index] = key.split('#');
        expect(sectionTitle(course, chapterSlug!, Number(index)), `${key} in ${lng}`).toBe(
          bridge.anchor[anchorAt],
        );
      }
    }
    for (const { lng, learn, anchorAt } of LOCALES) {
      for (const [index, bridge] of Object.entries(CONCEPT_BRIDGES)) {
        expect(learn.concepts.list[Number(index)]?.title, `concept ${index} in ${lng}`).toBe(
          bridge.anchor[anchorAt],
        );
      }
    }
  });

  // A bridge is authored once and serves both languages, which only holds while
  // the two locales describe the same content in the same order.
  it('sees the same content structure in both languages', () => {
    expect(courseEn.chapters.map((c) => c.slug)).toEqual(courseFr.chapters.map((c) => c.slug));
    expect(courseEn.chapters.map((c) => c.sections.length)).toEqual(
      courseFr.chapters.map((c) => c.sections.length),
    );
    expect(learnEn.concepts.list).toHaveLength(learnFr.concepts.list.length);
  });

  it('translates its own wording in both languages', () => {
    for (const { learn } of LOCALES) {
      expect(learn.bridge.label).toBeTruthy();
      expect(learn.bridge.openTool).toContain('{{tool}}');
    }
  });
});
