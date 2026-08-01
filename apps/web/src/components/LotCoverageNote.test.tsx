import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import i18n from '../i18n';
import { LotCoverageNote } from './LotCoverageNote';

/**
 * The sentence that explains the dashes on the performance page. Without it the
 * reader sees half a page of blanks and has no way to tell a product that cannot
 * know from a product that is broken.
 */
describe('LotCoverageNote', () => {
  beforeAll(async () => {
    await i18n.changeLanguage('fr');
  });
  afterEach(cleanup);

  it('reste muet quand chaque ligne investie porte ses lots', () => {
    render(
      <LotCoverageNote coverage={{ investedLines: 3, linesWithLots: 3, linesWithoutLots: 0 }} />,
    );
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('reste muet sans bloc de couverture', () => {
    render(<LotCoverageNote coverage={null} />);
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('compte les lignes decouvertes et le dit au singulier', async () => {
    render(
      <LotCoverageNote coverage={{ investedLines: 3, linesWithLots: 2, linesWithoutLots: 1 }} />,
    );
    const note = screen.getByRole('status');
    expect(note.textContent).toContain('1 de vos 3 lignes investies ne porte aucun lot');
    expect(note.textContent).toContain('inconnu et non nul');
  });

  it('accorde le pluriel quand plusieurs lignes manquent', () => {
    render(
      <LotCoverageNote coverage={{ investedLines: 3, linesWithLots: 0, linesWithoutLots: 3 }} />,
    );
    expect(screen.getByRole('status').textContent).toContain(
      '3 de vos 3 lignes investies ne portent aucun lot',
    );
  });

  it('dit la meme chose en anglais', async () => {
    await i18n.changeLanguage('en');
    render(
      <LotCoverageNote coverage={{ investedLines: 2, linesWithLots: 0, linesWithoutLots: 2 }} />,
    );
    expect(screen.getByRole('status').textContent).toContain(
      '2 of your 2 invested lines carry no dated buy or sell lot',
    );
    await i18n.changeLanguage('fr');
  });
});
