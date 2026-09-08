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
      <LotCoverageNote
        coverage={{ investedLines: 3, linesWithLots: 3, linesWithoutLots: 0, linesWithoutPrice: 0 }}
      />,
    );
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('reste muet sans bloc de couverture', () => {
    render(<LotCoverageNote coverage={null} />);
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('compte les lignes decouvertes et le dit au singulier', async () => {
    render(
      <LotCoverageNote
        coverage={{ investedLines: 3, linesWithLots: 2, linesWithoutLots: 1, linesWithoutPrice: 0 }}
      />,
    );
    const note = screen.getByRole('status');
    expect(note.textContent).toContain('1 de vos 3 lignes investies ne porte aucun lot');
    expect(note.textContent).toContain('inconnu et non nul');
  });

  it('accorde le pluriel quand plusieurs lignes manquent', () => {
    render(
      <LotCoverageNote
        coverage={{ investedLines: 3, linesWithLots: 0, linesWithoutLots: 3, linesWithoutPrice: 0 }}
      />,
    );
    expect(screen.getByRole('status').textContent).toContain(
      '3 de vos 3 lignes investies ne portent aucun lot',
    );
  });

  it('dit pourquoi la plus-value affichee ne couvre pas tout le livre', () => {
    // The audit's sequence: two ETFs, one of them quoted by nothing. The tile above shows
    // +2 000 and it is right -- about one of the two lines, which is what this says.
    render(
      <LotCoverageNote
        coverage={{
          investedLines: 1,
          linesWithLots: 1,
          linesWithoutLots: 0,
          linesWithoutPrice: 1,
        }}
        contributionsSource="lots"
      />,
    );
    const note = screen.getByRole('status');
    expect(note.textContent).toContain("1 de vos 2 lignes investies n'est cotée par aucune source");
    expect(note.textContent).toContain('ne décrivent que vos lignes cotées');
    // And not the sentence about the dated lots, which is a different absence: both lines
    // carry theirs.
    expect(note.textContent).not.toContain('lot daté');
  });

  it('dit pourquoi le chiffre se tait quand rien n est cote', () => {
    render(
      <LotCoverageNote
        coverage={{
          investedLines: 0,
          linesWithLots: 0,
          linesWithoutLots: 0,
          linesWithoutPrice: 2,
        }}
        contributionsSource={null}
      />,
    );
    const note = screen.getByRole('status');
    expect(note.textContent).toContain("Aucune de vos lignes investies n'est cotée");
    expect(note.textContent).toContain('restent vides');
  });

  it('accorde le pluriel des lignes non cotees', () => {
    render(
      <LotCoverageNote
        coverage={{
          investedLines: 1,
          linesWithLots: 1,
          linesWithoutLots: 0,
          linesWithoutPrice: 2,
        }}
      />,
    );
    expect(screen.getByRole('status').textContent).toContain(
      '2 de vos 3 lignes investies ne sont cotées par aucune source',
    );
  });

  it('dit les deux absences quand elles sont la toutes les deux', () => {
    render(
      <LotCoverageNote
        coverage={{
          investedLines: 2,
          linesWithLots: 1,
          linesWithoutLots: 1,
          linesWithoutPrice: 1,
        }}
        contributionsSource={null}
      />,
    );
    const note = screen.getByRole('status');
    // The price first: it says which lines the row above describes at all, before what is
    // missing inside them.
    expect(note.textContent).toMatch(/cotée par aucune source[\s\S]*ne porte aucun lot/);
  });

  it('dit la meme chose en anglais', async () => {
    await i18n.changeLanguage('en');
    render(
      <LotCoverageNote
        coverage={{ investedLines: 2, linesWithLots: 0, linesWithoutLots: 2, linesWithoutPrice: 0 }}
      />,
    );
    expect(screen.getByRole('status').textContent).toContain(
      '2 of your 2 invested lines carry no dated buy or sell lot',
    );
    cleanup();
    render(
      <LotCoverageNote
        coverage={{
          investedLines: 1,
          linesWithLots: 1,
          linesWithoutLots: 0,
          linesWithoutPrice: 1,
        }}
      />,
    );
    expect(screen.getByRole('status').textContent).toContain(
      '1 of your 2 invested lines is quoted by no source',
    );
    await i18n.changeLanguage('fr');
  });
});
