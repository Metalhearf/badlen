import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import { installLocalStorage } from '../test/localStorage';
import { installMatchMedia } from '../test/matchMedia';
import { OverviewGradient } from './OverviewGradient';
import { setPreference } from '../lib/preferences';

installLocalStorage();
installMatchMedia();

const mountMain = () => {
  const main = document.createElement('main');
  main.id = 'main';
  document.body.append(main);
  return main;
};

beforeEach(() => {
  // A browser without WebGL2 answers null; jsdom would log "not implemented" instead.
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
});

afterEach(() => {
  cleanup();
  document.getElementById('main')?.remove();
  localStorage.clear();
  vi.restoreAllMocks();
});

describe('the overview gradient, from the Gradient preference', () => {
  it('draws no canvas for none, the default', () => {
    const main = mountMain();
    setPreference('gradient', 'none');
    render(<OverviewGradient />);
    expect(main.querySelector('canvas')).toBeNull();
  });

  it('draws a canvas at the top of #main for each of the three choices, and none after going back', () => {
    const main = mountMain();
    for (const kind of ['arc', 'ribbon', 'satin']) {
      act(() => setPreference('gradient', kind));
      const { unmount } = render(<OverviewGradient />);
      const canvas = main.querySelector('canvas')!;
      expect(canvas.getAttribute('aria-hidden')).toBe('true');
      expect(canvas.className).toContain('top-0');
      unmount();
    }
    act(() => setPreference('gradient', 'none'));
    render(<OverviewGradient />);
    expect(main.querySelector('canvas')).toBeNull();
  });

  it('treats a value it does not know as none', () => {
    const main = mountMain();
    act(() => setPreference('gradient', 'aurora'));
    render(<OverviewGradient />);
    expect(main.querySelector('canvas')).toBeNull();
  });
});
