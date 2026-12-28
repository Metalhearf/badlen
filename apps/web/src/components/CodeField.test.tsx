import { useState } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import { installLocalStorage } from '../test/localStorage';
import { readSource } from '../test/sources';
import { SKINS } from '../theme/skins';

installLocalStorage();

const { CodeField } = await import('./ui');

function Harness() {
  const [code, setCode] = useState('');
  return <CodeField id="code" label="Code" value={code} onChange={setCode} />;
}

/** Write into the field the way the browser does, so React's onChange runs. */
function typeInto(input: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
  act(() => {
    setter?.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

describe('the completion cue on the six-digit code', () => {
  afterEach(cleanup);

  // A refused code keeps its six digits and its green tick beside the refusal otherwise.
  it('is withdrawn while the code is refused', () => {
    const { container } = render(
      <CodeField id="code" label="Code" value="000000" onChange={() => {}} invalid />,
    );
    expect((screen.getByLabelText('Code') as HTMLInputElement).className).not.toContain(
      'is-complete',
    );
    expect(container.querySelector('.field-code-check')!.getAttribute('class')).not.toContain(
      'is-complete',
    );
  });

  it('settles in on the sixth digit and reverses when one is removed', () => {
    const { container } = render(<Harness />);
    const input = screen.getByLabelText('Code') as HTMLInputElement;
    const check = container.querySelector('.field-code-check')!;

    typeInto(input, '12345');
    expect(input.className).not.toContain('is-complete');
    expect(check.getAttribute('class')).not.toContain('is-complete');

    typeInto(input, '123456');
    expect(input.className).toContain('is-complete');
    expect(check.getAttribute('class')).toContain('is-complete');

    // Back down: the cue is a statement about the field's content, not a reward
    // that was earned once.
    typeInto(input, '12345');
    expect(input.className).not.toContain('is-complete');
    expect(check.getAttribute('class')).not.toContain('is-complete');
  });

  it('arrives complete when the whole code is pasted at once', () => {
    render(<Harness />);
    const input = screen.getByLabelText('Code') as HTMLInputElement;
    typeInto(input, '123 456');
    expect(input.value).toBe('123456');
    expect(input.className).toContain('is-complete');
  });

  it('carries a shape as well as a colour, and keeps it out of the reading order', () => {
    // A cue carried by hue alone is no cue for a reader who cannot tell the hue.
    // The mark is decorative for a screen reader: the value it duplicates is the
    // one the reader just typed.
    const { container } = render(<Harness />);
    const check = container.querySelector('.field-code-check')!;
    expect(check.tagName.toLowerCase()).toBe('svg');
    expect(check.getAttribute('aria-hidden')).toBe('true');
  });
});

/**
 * The cue, checked against the palettes rather than against the palette it was
 * drawn in, the way realEstate.test.ts checks the DPE grades.
 *
 * --positive is a theme token, so the settle is a different colour in each of the
 * 24 palettes and legible in none of them by construction. What is asserted is the
 * requirement: the digits stay AA-legible on the field they sit in, and the border
 * stays distinguishable both from the field's own fill and from the page behind it.
 */
const AA_NORMAL = 4.5;
/** WCAG 1.4.11: a boundary that carries meaning is a non-text contrast. */
const NON_TEXT = 3;

// Read from the working directory rather than from import.meta.url: the jsdom
// environment hands modules an http:// url, which readFileSync will not take.
const css = readSource('index.css');

/** One selector a token block can be written under. */
const SELECTOR = String.raw`(?::root|\[data-theme='dark'\]|\[data-skin='[a-z-]+'\](?:\[data-theme='dark'\])?)`;

/**
 * Every token block of index.css, as selector -> declarations.
 *
 * A block can carry a comma-separated list of selectors, since the default palette is
 * written under `:root, [data-skin='tokyo-night']` so that a preview box can ask for it by
 * name, and each of them is recorded against the same declarations.
 */
function tokenBlocks(): Map<string, Record<string, string>> {
  const blocks = new Map<string, Record<string, string>>();
  const rules = css.matchAll(
    new RegExp(`((?:${SELECTOR},\\s*)*${SELECTOR})\\s*\\{([^}]*)\\}`, 'g'),
  );
  for (const [, selectors, body] of rules) {
    const declarations: Record<string, string> = {};
    for (const [, name, value] of body!.matchAll(/(--[a-z0-9-]+):\s*([^;]+);/g))
      declarations[name!] = value!.trim();
    for (const selector of selectors!.split(/,\s*/)) blocks.set(selector, declarations);
  }
  return blocks;
}

/**
 * The 24 palettes a reader can be in: every skin in both appearances, resolved the
 * way the cascade resolves them (later block wins). `tokyo-night` is the default skin:
 * its block is the `:root` one, so the chain starts and ends there.
 */
function palettes(): { name: string; tokens: Record<string, string> }[] {
  const blocks = tokenBlocks();
  const resolved: { name: string; tokens: Record<string, string> }[] = [];
  for (const skin of SKINS) {
    for (const mode of skin.modes) {
      const chain = [
        ':root',
        ...(mode === 'dark' ? ["[data-theme='dark']"] : []),
        ...(skin.id === 'tokyo-night'
          ? []
          : [
              `[data-skin='${skin.id}']`,
              ...(mode === 'dark' ? [`[data-skin='${skin.id}'][data-theme='dark']`] : []),
            ]),
      ];
      const tokens: Record<string, string> = {};
      for (const selector of chain) Object.assign(tokens, blocks.get(selector) ?? {});
      resolved.push({ name: `${skin.id} ${mode}`, tokens });
    }
  }
  return resolved;
}

function channel(hex: string, at: number): number {
  return parseInt(hex.slice(at, at + 2), 16);
}

function luminance(hex: string): number {
  const srgb = [0, 2, 4].map((i) => {
    const c = channel(hex.replace('#', ''), i) / 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * srgb[0]! + 0.7152 * srgb[1]! + 0.0722 * srgb[2]!;
}

function contrast(a: string, b: string): number {
  const [la, lb] = [luminance(a), luminance(b)];
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

describe('the completion cue across the palettes', () => {
  it('covers all 24 of them', () => {
    expect(palettes()).toHaveLength(24);
  });

  it('keeps the settled digits readable on the field they sit in', () => {
    for (const { name, tokens } of palettes()) {
      const ratio = contrast(tokens['--positive']!, tokens['--surface']!);
      expect(
        ratio,
        `${name} (${tokens['--positive']} on ${tokens['--surface']})`,
      ).toBeGreaterThanOrEqual(AA_NORMAL);
    }
  });

  it('keeps the settled border visible against the field and against the page', () => {
    for (const { name, tokens } of palettes()) {
      for (const behind of ['--surface', '--paper'] as const) {
        const ratio = contrast(tokens['--positive']!, tokens[behind]!);
        expect(ratio, `${name}, border on ${behind} (${tokens[behind]})`).toBeGreaterThanOrEqual(
          NON_TEXT,
        );
      }
    }
  });

  it('is drawn from the palette rather than from a fixed colour', () => {
    // The opposite requirement to the DPE badge: this cue has to follow the
    // reader's palette, so a literal here would be the defect.
    const rule = /\.field-code\.is-complete\s*\{([^}]*)\}/.exec(css)?.[1] ?? '';
    expect(rule).toContain('border-color: var(--positive)');
    expect(rule).toContain('color: var(--positive)');
    expect(rule).not.toMatch(/#[0-9a-f]{3,8}/i);
  });

  it('drops the movement, not the cue, under prefers-reduced-motion', () => {
    const reduced = /@media \(prefers-reduced-motion: reduce\) \{([\s\S]*?)\n\}/g;
    const block = [...css.matchAll(reduced)]
      .map((m) => m[1]!)
      .find((b) => b.includes('.field-code'));
    expect(block, 'no reduced-motion block covers .field-code').toBeTruthy();
    expect(block).toContain('transition: none');
    // The end state is a colour, not an animation, so nothing about it is undone
    // here: only the way it is reached.
    expect(block).not.toContain('--positive');
  });
});
