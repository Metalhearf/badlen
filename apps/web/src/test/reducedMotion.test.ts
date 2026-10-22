// @vitest-environment node
// Nothing here renders: it reads the app's own stylesheet.
import { describe, expect, it } from 'vitest';
import { readSource } from './sources';

/**
 * The entrance animation under a reader who asked for less movement.
 *
 * `.animate-rise` is posted on ninety call sites across sixty files, so the guard cannot
 * live at any of them: it is one media block in `index.css`, and this is what holds it
 * there. The app honours the preference in four other places already; this is the fifth,
 * and the only one that covers something every screen paints.
 *
 * Reduced motion is not no feedback: the fade stays, because the card still has to say it
 * has arrived. What goes is the 8px of travel, which is the part that moves the picture.
 */
describe('the entrance animation under prefers-reduced-motion', () => {
  const css = readSource('index.css');

  const reduced = [...css.matchAll(/@media \(prefers-reduced-motion: reduce\) \{([\s\S]*?)\n\}/g)]
    .map((m) => m[1]!)
    .find((b) => b.includes('.animate-rise'));

  it('is covered by a reduced-motion block', () => {
    expect(reduced, 'no reduced-motion block covers .animate-rise').toBeTruthy();
  });

  it('drops the travel and keeps the fade', () => {
    const name = /animation:\s*([\w-]+)/.exec(reduced ?? '')?.[1];
    expect(name, 'the block leaves .animate-rise on an animation that moves it').not.toBe('rise');
    const frames = new RegExp(`@keyframes ${name} \\{([\\s\\S]*?)\\n\\}`).exec(css)?.[1] ?? '';
    expect(frames, `@keyframes ${name} is missing`).toContain('opacity');
    expect(frames, 'the replacement still translates').not.toContain('transform');
  });
});
