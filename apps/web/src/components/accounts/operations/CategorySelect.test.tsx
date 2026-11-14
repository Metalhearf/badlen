import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { installMatchMedia } from '../../../test/matchMedia';
import type { TxRow } from '../../../lib/movements';

const i18n = (await import('../../../i18n')).default;
const { CategorySelect } = await import('./CategorySelect');

const TX: TxRow = {
  id: 'tx-1',
  date: '2026-03-04',
  amount: '-42.00',
  label: 'Boulangerie',
  type: 'expense',
  accountId: 'acc-1',
  accountName: 'Compte courant',
  categoryId: null,
};

/** Two families of the default tree, as the API sends them (by name), and one of the reader's. */
const CATEGORIES = [
  { id: 'c-cave', name: 'Cave à vin', parentId: null, seedKey: null },
  { id: 'c-home', name: 'Logement', parentId: null, seedKey: 'logement' },
  { id: 'c-water', name: 'Eau', parentId: 'c-home', seedKey: 'logement/eau' },
  { id: 'c-rent', name: 'Loyer et charges', parentId: 'c-home', seedKey: 'logement/loyer' },
  { id: 'c-health', name: 'Santé', parentId: null, seedKey: 'sante' },
  { id: 'c-pharma', name: 'Pharmacie', parentId: 'c-health', seedKey: 'sante/pharmacie' },
  { id: 'c-daily', name: 'Vie quotidienne', parentId: null, seedKey: 'vie-quotidienne' },
  { id: 'c-food', name: 'Alimentation', parentId: 'c-daily', seedKey: 'vie-quotidienne/alim' },
];

beforeAll(async () => {
  installMatchMedia(false);
  await i18n.changeLanguage('fr');
});

afterEach(cleanup);

function open(categoryId: string | null = null) {
  const onChange = vi.fn();
  render(<CategorySelect tx={{ ...TX, categoryId }} categories={CATEGORIES} onChange={onChange} />);
  fireEvent.click(screen.getByRole('combobox', { name: 'Catégorie de Boulangerie' }));
  const search = screen.getByRole('combobox', { name: 'Rechercher une catégorie…' });
  return { onChange, search };
}

const options = () =>
  within(screen.getByRole('listbox'))
    .getAllByRole('option')
    .map((o) => o.textContent);
const activeOption = (search: HTMLElement) =>
  document.getElementById(search.getAttribute('aria-activedescendant')!)?.textContent;
const key = (search: HTMLElement, k: string) =>
  act(() => void fireEvent.keyDown(search, { key: k }));

describe('the category picker of an operation', () => {
  it('opens on the families, with the search box focused', () => {
    const { search } = open();
    expect(document.activeElement).toBe(search);
    expect(options()).toEqual([
      'Non catégorisé',
      'Cave à vin',
      'Logement2 sous-catégories',
      'Santé1 sous-catégorie',
      'Vie quotidienne1 sous-catégorie',
    ]);
  });

  it('paints a family hue on the wash only, the icon in ink', () => {
    open();
    const mark = screen.getByRole('option', { name: /^Logement/ }).querySelector('[aria-hidden]')!;
    expect((mark as HTMLElement).style.color).toBe('var(--ink-soft)');
    expect((mark as HTMLElement).style.backgroundColor).toContain('var(--c-real-estate)');
  });

  it('reveals the sub-categories of a family, and goes back to the families', () => {
    open();
    fireEvent.click(screen.getByRole('option', { name: /^Logement/ }));
    expect(options()).toEqual(['LogementToute la famille', 'Eau', 'Loyer et charges']);
    expect(screen.getByRole('status').textContent).toBe('Logement, 2 sous-catégories');

    fireEvent.click(screen.getByRole('button', { name: 'Toutes les familles' }));
    expect(options()[0]).toBe('Non catégorisé');
  });

  it('chooses a sub-category with a click', () => {
    const { onChange } = open();
    fireEvent.click(screen.getByRole('option', { name: /^Vie quotidienne/ }));
    fireEvent.click(screen.getByRole('option', { name: 'Alimentation' }));
    expect(onChange).toHaveBeenCalledWith('c-food');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('chooses the family itself too', () => {
    const { onChange } = open();
    fireEvent.click(screen.getByRole('option', { name: /^Santé/ }));
    fireEvent.click(screen.getByRole('option', { name: 'SantéToute la famille' }));
    expect(onChange).toHaveBeenCalledWith('c-health');
  });

  it('searches the whole tree as the reader types, without accents or case', () => {
    const { search, onChange } = open();
    fireEvent.change(search, { target: { value: 'ALIM' } });
    // The family a result belongs to is said under it.
    expect(options()).toEqual(['AlimentationVie quotidienne']);

    fireEvent.change(search, { target: { value: 'sante' } });
    expect(options()).toEqual(['SantéToute la famille']);

    // Where a word starts comes before where it is merely contained.
    fireEvent.change(search, { target: { value: 'c' } });
    expect(options()).toEqual([
      'Cave à vinToute la famille',
      'Non catégorisé',
      'Loyer et chargesLogement',
      'PharmacieSanté',
    ]);
    expect(screen.getByRole('status').textContent).toBe('4 catégories trouvées');

    // Enter takes the first.
    key(search, 'Enter');
    expect(onChange).toHaveBeenCalledWith('c-cave');
  });

  it('leaves an Enter that confirms an IME composition to the input method', () => {
    const { search, onChange } = open();
    fireEvent.change(search, { target: { value: 'c' } });
    act(() => void fireEvent.keyDown(search, { key: 'Enter', isComposing: true }));
    act(() => void fireEvent.keyDown(search, { key: 'Enter', keyCode: 229 }));
    expect(onChange).not.toHaveBeenCalled();
    key(search, 'Enter');
    expect(onChange).toHaveBeenCalledWith('c-cave');
  });

  it('says so when nothing matches', () => {
    const { search } = open();
    fireEvent.change(search, { target: { value: 'zzz' } });
    expect(screen.getByRole('status').textContent).toBe('Aucune catégorie ne contient « zzz »');
    expect(screen.queryAllByRole('option')).toEqual([]);
  });

  it('is driven from the keyboard alone', () => {
    const { search, onChange } = open();
    expect(activeOption(search)).toBe('Non catégorisé');
    key(search, 'ArrowDown');
    key(search, 'ArrowDown');
    expect(activeOption(search)).toBe('Logement2 sous-catégories');

    key(search, 'Enter');
    expect(activeOption(search)).toBe('Eau');
    key(search, 'Backspace');
    expect(activeOption(search)).toBe('Logement2 sous-catégories');

    key(search, 'ArrowRight');
    key(search, 'ArrowDown');
    expect(activeOption(search)).toBe('Loyer et charges');
    key(search, 'Enter');
    expect(onChange).toHaveBeenCalledWith('c-rent');
    expect(document.activeElement).toBe(
      screen.getByRole('combobox', { name: 'Catégorie de Boulangerie' }),
    );
  });

  it('opens on the family of the current category, and Escape changes nothing', () => {
    const { search, onChange } = open('c-water');
    expect(activeOption(search)).toBe('Logement2 sous-catégories');
    key(search, 'Enter');
    expect(activeOption(search)).toBe('Eau');

    act(() => void fireEvent.keyDown(document, { key: 'Escape' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(onChange).not.toHaveBeenCalled();
  });

  it('shows the current category on its trigger, its family left to the icon', () => {
    render(
      <CategorySelect
        tx={{ ...TX, categoryId: 'c-water' }}
        categories={CATEGORIES}
        onChange={() => {}}
      />,
    );
    expect(screen.getByRole('combobox').textContent).toBe('Eau');
    expect(screen.getByRole('combobox').title).toBe('Logement > Eau');
  });

  it('names a family of the reader own, which has no icon to say it', () => {
    render(
      <CategorySelect
        tx={{ ...TX, categoryId: 'c-mine' }}
        categories={[
          ...CATEGORIES,
          { id: 'c-mine', name: 'Grands crus', parentId: 'c-cave', seedKey: null },
        ]}
        onChange={() => {}}
      />,
    );
    expect(screen.getByRole('combobox').textContent).toBe('Cave à vin > Grands crus');
  });
});
