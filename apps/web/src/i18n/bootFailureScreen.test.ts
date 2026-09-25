import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { renderBootFailureScreen } from './bootFailureScreen';

/** The policy the API really serves, read from the file that declares it. */
function servedScriptSrc(): string {
  // Resolved from the web package root, which is vitest's working directory here.
  const source = readFileSync(resolve('../api/src/common/security-headers.ts'), 'utf8');
  const directive = source.match(/"(script-src [^"]*)"/)?.[1];
  expect(directive, 'no script-src in the served policy').toBeTruthy();
  return directive!;
}

describe('the boot failure screen', () => {
  it('offers a reload that the served policy cannot disarm', () => {
    // jsdom runs an `onclick` attribute happily, so asserting that the button works
    // here would pass on the dead version too. What the browser refuses is the
    // attribute itself, so the assertion is that none is asked for, against the very
    // directive that refuses it.
    expect(servedScriptSrc()).not.toContain("'unsafe-inline'");

    const root = document.createElement('div');
    const reload = vi.fn();
    renderBootFailureScreen(root, reload);

    for (const el of root.querySelectorAll('*')) {
      const inline = [...el.attributes].filter((a) => a.name.startsWith('on'));
      expect(
        inline.map((a) => a.name),
        `${el.tagName} carries an inline handler`,
      ).toEqual([]);
    }
    expect(root.innerHTML).not.toContain('javascript:');

    const button = root.querySelector('button')!;
    button.click();
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('speaks both languages, since neither is loaded', () => {
    const root = document.createElement('div');
    renderBootFailureScreen(root, () => {});
    expect(root.textContent).toContain('Les textes de l’interface n’ont pas pu être chargés.');
    expect(root.textContent).toContain('The interface text could not be loaded.');
    expect(root.querySelector('button')?.textContent).toBe('Recharger / Reload');
  });
});
