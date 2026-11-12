import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Select } from '../components/ui';

/**
 * A list that opens has to say what it is a list of: `listbox` is named only by its
 * author, so an unnamed one reads "list box, five items" (WCAG 4.1.2). Only the overlay
 * run of `tools/a11y.mjs` sees it, once for all. This asks for the name the renderer
 * computes; that every list asks for one is `badlen/listbox-name` in tools/eslint-rules.
 */
describe('the list a Select opens', () => {
  const OPTIONS = [
    { value: 'all', label: 'Toutes les catégories' },
    { value: 'cash', label: 'Liquidités' },
  ];

  it('is named by its trigger when the caller gives it no label of its own', () => {
    render(<Select value="all" onChange={() => {}} options={OPTIONS} />);
    fireEvent.click(screen.getByRole('button'));
    // Computed from `aria-labelledby`: the trigger, which says what the list is for.
    expect(screen.getByRole('listbox', { name: 'Toutes les catégories' })).toBeTruthy();
  });

  it('keeps the caller"s own label when there is one', () => {
    render(<Select value="all" onChange={() => {}} options={OPTIONS} ariaLabel="Catégorie" />);
    fireEvent.click(screen.getByRole('button', { name: /, Catégorie$/ }));
    expect(screen.getByRole('listbox', { name: 'Catégorie' })).toBeTruthy();
  });

  it("starts its trigger's name with the words the trigger shows", () => {
    render(<Select value="all" onChange={() => {}} options={OPTIONS} ariaLabel="Catégorie" />);
    const trigger = screen.getByRole('button', { name: /, Catégorie$/ });
    expect(trigger.getAttribute('aria-label')).toBe(`${trigger.textContent}, Catégorie`);
  });
});

describe('the list a Select opens, under the keyboard', () => {
  it('moves between its options with the arrows, wrapping at both ends', () => {
    const options = [
      { value: 'a', label: 'Alimentation' },
      { value: 'b', label: 'Bricolage' },
      { value: 'c', label: 'Culture' },
    ];
    render(<Select value="a" onChange={() => {}} options={options} ariaLabel="Catégorie" />);
    fireEvent.click(screen.getByRole('button'));
    const focused = () => document.activeElement?.textContent;
    expect(focused()).toBe('Alimentation');
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowDown' });
    expect(focused()).toBe('Bricolage');
    fireEvent.keyDown(document.activeElement!, { key: 'End' });
    expect(focused()).toBe('Culture');
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowDown' });
    expect(focused()).toBe('Alimentation');
  });
});
