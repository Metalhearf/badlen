import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Select } from '../components/ui';
import { sources as appSources } from './sources';

/**
 * A list that opens has to say what it is a list of.
 *
 * `listbox` is one of the roles whose name comes from the author and from nowhere else:
 * unlike a button, it is never named by what it contains, so a list of five categories
 * with no `aria-label` is announced as "list box, five items" and nothing more (WCAG
 * 4.1.2). A `<Select>` call site that passes no `ariaLabel` opens a list in exactly that
 * state.
 *
 * Only the overlay run of `tools/a11y.mjs` sees it, because a closed list is in no
 * accessibility tree, and it reports *one* finding however many there are: nameless panels
 * all share the same signature, so the sweep opens the first and counts the rest as
 * repeats. The count of the defect is therefore a fact about the sources, which is the
 * half of this file that reads them.
 */
describe('the list a Select opens', () => {
  const OPTIONS = [
    { value: 'all', label: 'Toutes les catégories' },
    { value: 'cash', label: 'Liquidités' },
  ];

  it('is named by its trigger when the caller gives it no label of its own', () => {
    render(<Select value="all" onChange={() => {}} options={OPTIONS} />);
    fireEvent.click(screen.getByRole('button'));
    // The name is computed from `aria-labelledby` by the same algorithm a reader uses,
    // and what it resolves to is the trigger: the one thing on screen that says what the
    // list is for.
    expect(screen.getByRole('listbox', { name: 'Toutes les catégories' })).toBeTruthy();
  });

  it('keeps the caller"s own label when there is one', () => {
    render(<Select value="all" onChange={() => {}} options={OPTIONS} ariaLabel="Catégorie" />);
    fireEvent.click(screen.getByRole('button', { name: 'Catégorie' }));
    expect(screen.getByRole('listbox', { name: 'Catégorie' })).toBeTruthy();
  });

  it('leaves no list in the sources that can open without a name', () => {
    const nameless: string[] = [];
    for (const { file, text } of appSources(['.tsx'])) {
      // Comments out first, both kinds. A sentence inside the tag explaining why the
      // name is there is allowed to hold a `>`, and one of them does, which would read as
      // the tag closing halfway through the paragraph; and the docblock of `Select`
      // quotes `role="listbox"` while explaining it, which would read as a second list.
      const source = text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
      for (const m of source.matchAll(/role="listbox"/g)) {
        const tag = source.slice(m.index, source.indexOf('>', m.index));
        if (/aria-label(?:ledby)?=/.test(tag)) continue;
        nameless.push(file);
      }
    }
    expect(nameless).toEqual([]);
  });
});
