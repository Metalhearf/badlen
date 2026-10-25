import { beforeAll, describe, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { installLocalStorage } from '../../test/localStorage';
import { stubElementRect } from '../../test/rect';
import type { AccountRow } from '../../lib/accounts';
import type { CategorySplit } from '../../lib/wealthScreen';

installLocalStorage();
// jsdom lays nothing out and recharts draws no arc into a box of zero.
stubElementRect(640, 256);

await import('recharts');
const { WealthRing } = await import('./WealthRing');
const { useActiveSegment } = await import('../../lib/useActiveSegment');
const i18n = (await import('../../i18n')).default;

const family = (key: string, label: string, total: string, accounts: number) => ({
  key,
  label,
  total,
  accounts: Array.from({ length: accounts }, () => ({}) as AccountRow),
});

/** Two pockets of two families and one of one: 5 + 1, 10, 20 + 4 thousand. */
const SPLIT: CategorySplit = {
  assets: [
    family('livret', 'Livrets', '5000', 2),
    family('courant', 'Comptes courants', '1000', 1),
    family('investissement', 'Actions & fonds', '10000', 2),
    family('immobilier', 'Immobilier', '20000', 1),
    family('crowdlending', 'Crowdlending', '4000', 1),
  ],
  liabilities: [],
  assetTotal: '40000',
};

beforeAll(async () => {
  await i18n.changeLanguage('fr');
});

function Ring({ split = SPLIT }: { split?: CategorySplit }) {
  return <WealthRing split={split} segment={useActiveSegment()} />;
}

/** The arcs of each ring, inner first, in the order the data lists them. */
function rings(container: HTMLElement) {
  return [...container.querySelectorAll('.recharts-pie')].map((pie) => [
    ...pie.querySelectorAll<SVGPathElement>('path.recharts-sector'),
  ]);
}
const opacities = (arcs: SVGPathElement[]) => arcs.map((arc) => arc.getAttribute('fill-opacity'));

describe('the double ring of the wealth screen', () => {
  it('draws one inner arc per pocket and one outer arc per family', () => {
    const { container } = render(<Ring />);
    const [inner, outer] = rings(container);
    expect(inner).toHaveLength(3);
    expect(outer).toHaveLength(5);
  });

  // The pockets used to borrow the hues of Comptes courants, Actions & fonds and Immobilier,
  // and a reader took the pocket for the family.
  it('paints the pockets in steps of ink, never in a family colour', () => {
    const { container } = render(<Ring />);
    for (const arc of rings(container)[0]!) {
      expect(arc.getAttribute('fill')).toContain('var(--ink)');
      expect(arc.getAttribute('fill')).not.toContain('--c-');
    }
  });

  it('lights a family and its arc from its legend entry, and dims the rest', () => {
    const { container } = render(<Ring />);
    const entry = screen.getByText('Actions & fonds').closest('li')!;
    fireEvent.mouseEnter(entry);

    const [inner, outer] = rings(container);
    expect(opacities(outer!)).toEqual(['0.3', '0.3', '1', '0.3', '0.3']);
    expect(opacities(inner!)).toEqual(['0.3', '0.3', '0.3']);
    expect(entry.style.opacity).toBe('1');
    expect(screen.getByText('Livrets').closest('li')!.style.opacity).toBe('0.3');

    fireEvent.mouseLeave(entry);
    expect(opacities(rings(container)[1]!)).toEqual(['1', '1', '1', '1', '1']);
  });

  it('lights a pocket together with its families', () => {
    const { container } = render(<Ring />);
    fireEvent.mouseEnter(screen.getByText('Immobilisé').closest('p')!);

    const [inner, outer] = rings(container);
    expect(opacities(inner!)).toEqual(['0.3', '0.3', '1']);
    expect(opacities(outer!)).toEqual(['0.3', '0.3', '0.3', '1', '1']);
    expect(screen.getByText('Crowdlending').closest('li')!.style.opacity).toBe('1');
  });

  it('lets the keyboard reach and light what the pointer does', () => {
    const { container } = render(<Ring />);
    const pocket = screen.getByText('Disponible').closest('p')!;
    expect(pocket.tabIndex).toBe(0);
    expect(screen.getByText('Livrets').closest('li')!.tabIndex).toBe(0);

    fireEvent.focus(pocket);
    expect(opacities(rings(container)[1]!)).toEqual(['1', '1', '0.3', '0.3', '0.3']);
    fireEvent.blur(pocket);
    expect(opacities(rings(container)[1]!)).toEqual(['1', '1', '1', '1', '1']);
  });

  it('writes the pointed-at share in the centre, and the total again on release', () => {
    render(<Ring />);
    const pocket = screen.getByText('Immobilisé').closest('p')!;
    fireEvent.mouseEnter(pocket);
    expect(screen.getByText(/^24\s*k€$/)).toBeTruthy();
    expect(screen.getByText('2 familles')).toBeTruthy();
    expect(screen.queryByText('Actifs')).toBeNull();

    fireEvent.mouseLeave(pocket);
    fireEvent.focus(screen.getByText('Livrets').closest('li')!);
    expect(screen.getAllByText('Livrets')).toHaveLength(2);
    expect(screen.queryByText(/familles?$/)).toBeNull();
  });
});
