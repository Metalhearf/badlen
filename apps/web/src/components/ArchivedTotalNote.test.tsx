import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import i18n from '../i18n';
import { ArchivedTotalNote } from './ArchivedTotalNote';

const acc = (archived: boolean, valueEur: string) => ({ archived, valueEur });

/**
 * The sentence under a total that sums rows the page does not show. Archiving keeps
 * the value counted, which is the decision; the silence around it is what is fixed
 * here, since the accounts list hides those rows by default and the dashboard shows
 * none at all.
 */
describe('ArchivedTotalNote', () => {
  beforeAll(async () => {
    await i18n.changeLanguage('fr');
  });
  afterEach(cleanup);

  it('reste muet quand rien n est archive', () => {
    render(<ArchivedTotalNote accounts={[acc(false, '1000'), acc(false, '2000')]} />);
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('reste muet sur une page sans aucun compte', () => {
    render(<ArchivedTotalNote accounts={[]} />);
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('nomme le compte unique et son montant au singulier', () => {
    render(<ArchivedTotalNote accounts={[acc(false, '1000'), acc(true, '2500.50')]} />);
    const note = screen.getByRole('status');
    expect(note.textContent).toContain('1 compte archivé');
    // Intl separates the thousands with a narrow no-break space, which `\s` matches
    // and a typed space does not.
    expect(note.textContent).toMatch(/2\s500,50\s€/);
    expect(note.textContent).toContain('archiver ne retire pas sa valeur');
  });

  it('accorde le pluriel et additionne les archives entre eux', () => {
    render(
      <ArchivedTotalNote
        accounts={[acc(false, '1000'), acc(true, '250.55'), acc(true, '99.45')]}
      />,
    );
    const note = screen.getByRole('status');
    expect(note.textContent).toContain('2 comptes archivés');
    // 250,55 + 99,45 to the cent, and not the 350.00000000000006 a float gives.
    expect(note.textContent).toContain('350,00');
    expect(note.textContent).not.toMatch(/1\s000/);
  });

  // The gross figure holds no debt, so the amount named under it must hold none
  // either: an archived loan belongs to the net sentence and to no other.
  it('sort la dette archivee du montant annonce sous le brut', () => {
    const accounts = [acc(true, '5000'), acc(true, '-2000')];
    const { unmount } = render(<ArchivedTotalNote accounts={accounts} basis="net" />);
    expect(screen.getByRole('status').textContent).toMatch(/3\s000,00\s€/);
    unmount();
    render(<ArchivedTotalNote accounts={accounts} basis="gross" />);
    expect(screen.getByRole('status').textContent).toMatch(/5\s000,00\s€/);
  });

  // The accounts table names no basis: its header figure is the signed sum of
  // every account, so the sentence under it has to be the net one.
  it('parle du net quand la surface ne precise rien', () => {
    render(<ArchivedTotalNote accounts={[acc(true, '5000'), acc(true, '-2000')]} />);
    expect(screen.getByRole('status').textContent).toMatch(/3\s000,00\s€/);
  });

  // A table that breaks the figure down counts the archived accounts in each of its
  // subtotals, so one of them can exceed the rows drawn beneath it. Said here, once
  // for the table, rather than on each of six category headers.
  it('etend la reserve aux sous-totaux, et en nomme le prix, quand on le lui demande', () => {
    const accounts = [acc(false, '1000'), acc(true, '2500.50')];
    const { unmount } = render(<ArchivedTotalNote accounts={accounts} />);
    expect(screen.getByRole('status').textContent).not.toContain('sous-total');
    unmount();
    render(<ArchivedTotalNote accounts={accounts} subtotals />);
    const note = screen.getByRole('status');
    expect(note.textContent).toContain('chaque sous-total par catégorie');
    expect(note.textContent).toContain('dépasser les lignes affichées');
    expect(note.textContent).toMatch(/2\s500,50\s€/);
  });

  it('le dit en anglais', async () => {
    await i18n.changeLanguage('en');
    render(<ArchivedTotalNote accounts={[acc(true, '400'), acc(true, '600')]} />);
    const note = screen.getByRole('status');
    expect(note.textContent).toContain('2 archived accounts');
    expect(note.textContent).toContain('archiving does not remove their value');
    await i18n.changeLanguage('fr');
  });

  it('parle dans l encre douce, pas dans celle de l alerte', () => {
    // The total is complete and correct: this says where to look, and a caveat
    // in the alarm ink under a right figure is what teaches a reader to stop
    // reading the alarms that are about a wrong one.
    render(<ArchivedTotalNote accounts={[acc(true, '1000')]} />);
    const note = screen.getByRole('status');
    expect(note.className).toContain('text-ink-soft');
    expect(note.getAttribute('role')).not.toBe('alert');
  });
});
