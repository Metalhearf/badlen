// Source of the intent: a reload painted the default light palette for about 390 ms before
// React applied the cached one (audit of every screen); public/theme-init.js applies it first.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const script = readFileSync(resolve('public/theme-init.js'), 'utf8');
const run = () => new Function(script)();

beforeEach(() => {
  localStorage.clear();
  for (const a of ['data-theme', 'data-skin', 'data-vision'])
    document.documentElement.removeAttribute(a);
});

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
});

describe('theme-init.js', () => {
  it('wears the cached palette before anything is drawn', () => {
    localStorage.setItem('badlen-theme-mode', 'dark');
    localStorage.setItem('badlen-skin', 'dracula');
    localStorage.setItem('badlen-color-vision', 'deutan');
    run();
    const root = document.documentElement;
    expect(root.getAttribute('data-theme')).toBe('dark');
    expect(root.getAttribute('data-skin')).toBe('dracula');
    expect(root.getAttribute('data-vision')).toBe('deutan');
    expect(root.style.colorScheme).toBe('dark');
  });

  it('reads the quoted shape an older build wrote, and the older light/dark-only key', () => {
    localStorage.setItem('badlen-theme', 'dark');
    localStorage.setItem('badlen-skin', '"nord"');
    run();
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
    expect(document.documentElement.getAttribute('data-skin')).toBe('nord');
  });

  it('follows the system when the reader chose "system" or nothing', () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true }));
    run();
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
    expect(document.documentElement.hasAttribute('data-skin')).toBe(false);
    localStorage.setItem('badlen-theme-mode', 'light');
    run();
    expect(document.documentElement.getAttribute('data-theme')).toBe('light');
  });

  it('leaves the default palette alone when storage is refused', () => {
    vi.stubGlobal('localStorage', {
      getItem: () => {
        throw new Error('SecurityError');
      },
    });
    expect(run).not.toThrow();
    expect(document.documentElement.hasAttribute('data-theme')).toBe(false);
  });
});
