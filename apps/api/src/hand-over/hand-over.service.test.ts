// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import PDFDocument from 'pdfkit';
import { emptyDatabase } from '../common/test-db';
import { ValuationService } from '../accounts/valuation.service';
import { HandOverService, composeLetter, type LetterAccount } from './hand-over.service';
import { renderLetter } from './letter-pdf';

const TODAY = new Date('2026-10-29T12:00:00Z');
const FIELDS = {
  note: 'Rien ne presse.',
  contacts: '',
  papers: 'Classeur bleu.',
  untracked: '',
  showAmounts: true,
};
const line = (extra: Partial<LetterAccount>): LetterAccount => ({
  name: 'Compte',
  type: 'checking',
  institution: null,
  iban: null,
  openedAt: null,
  valueEur: '0.00',
  finances: null,
  ...extra,
});
const ACCOUNTS = [
  line({
    name: 'Courant',
    institution: 'Banque du Toucan',
    iban: 'FR7630006000011234567890189',
    openedAt: '2010-11-01',
    valueEur: '2500.00',
  }),
  line({
    name: 'Prêt',
    type: 'loan',
    institution: 'Banque du Toucan',
    valueEur: '-1000.00',
    finances: 'Résidence',
  }),
  line({ name: 'Contrat', type: 'av', institution: 'Sérénix', valueEur: '300.00' }),
  line({ name: 'Clé', type: 'crypto_wallet', valueEur: '200.00' }),
];

describe('the letter to the relatives', () => {
  it('lists the accounts by institution, with what a relative would get wrong said beside them', () => {
    const letter = composeLetter(
      { holder: 'Bill', fields: FIELDS, accounts: ACCOUNTS, today: TODAY },
      'fr',
    );
    expect(letter.before.map((s) => s.heading)).toEqual(['Un mot', 'Où sont les papiers']);
    expect(letter.byline).toContain('arrêtée le 29 octobre 2026');
    const [bank, insurer, wallet] = letter.accounts!.groups;
    expect(bank!.heading).toBe('Banque du Toucan');
    expect(bank!.lines[0]).toEqual({
      name: 'Courant',
      detail: 'Compte courant · FR76 •••• •••• •••• •••• •••• 189 · depuis novembre 2010',
      amount: '2 500,00 €',
    });
    expect(bank!.lines[1]!.detail).toContain('finance : Résidence');
    expect(bank!.lines[1]!.amount).toBe('-1 000,00 €');
    expect(insurer!.lines[0]!.detail).toContain('bénéficiaires');
    // No institution: the type names the group.
    expect(wallet!.heading).toBe('Portefeuille crypto');
    expect(wallet!.lines[0]!.detail).toContain('phrase de récupération');
    expect(letter.accounts!.total).toBe(
      "Au total, selon ces chiffres : 3 000,00 € d'avoirs et 1 000,00 € de dettes.",
    );
    expect(letter.after.at(-1)!.text).toContain('font foi');
    expect(letter.footer(1, 2)).toBe('imprimée le 29 octobre 2026 · page 1 sur 2');
  });

  it('counts an overdraft among the debts, as every other screen does', () => {
    const letter = composeLetter(
      {
        holder: 'Bill',
        fields: FIELDS,
        accounts: [
          line({ name: 'Courant', valueEur: '-300.00' }),
          line({ name: 'Livret', type: 'savings', valueEur: '10000.00' }),
        ],
        today: TODAY,
      },
      'fr',
    );
    expect(letter.accounts!.total).toMatch(/10\s000,00\s€ d'avoirs et 300,00\s€ de dettes/);
  });

  it('says no figure at all when the reader hides the amounts', () => {
    const letter = composeLetter(
      {
        holder: 'Bill',
        fields: { ...FIELDS, showAmounts: false },
        accounts: ACCOUNTS,
        today: TODAY,
      },
      'en',
    );
    const lines = letter.accounts!.groups.flatMap((g) => g.lines);
    expect(lines.every((l) => l.amount === null)).toBe(true);
    expect(letter.accounts!.total).toBeNull();
    expect(letter.after.at(-1)!.text).not.toContain('amounts');
    expect(letter.title).toBe('A letter to my family');
  });

  it('renders as a PDF of several numbered pages when the accounts run long', async () => {
    const many = Array.from({ length: 80 }, (_, i) => line({ name: `Compte ${i}` }));
    const pdf = await renderLetter(
      composeLetter({ holder: 'Bill', fields: FIELDS, accounts: many, today: TODAY }, 'fr'),
    );
    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
    expect(pdf.toString('latin1').match(/\/Type \/Page\b/g)!.length).toBeGreaterThan(1);
  });

  it('embeds the face as TrueType so accented French letters print', async () => {
    const fields = { ...FIELDS, note: 'Décès, héritage à répartir : œuvres, Noël, garçon.' };
    const pdf = await renderLetter(
      composeLetter({ holder: 'Bill', fields, accounts: [], today: TODAY }, 'fr'),
    );
    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
    expect(pdf.toString('latin1')).toContain('/FontFile2');
  });
});

describe('a letter over thousands of accounts', () => {
  it('names fifty accounts of one institution and counts the rest', () => {
    const many = Array.from({ length: 60 }, (_, i) =>
      line({ name: `Livret ${i}`, institution: 'Banque du Toucan', valueEur: '1.00' }),
    );
    const letter = composeLetter(
      { holder: 'Bill', fields: FIELDS, accounts: many, today: TODAY },
      'fr',
    );
    const [bank] = letter.accounts!.groups;
    expect(bank!.lines).toHaveLength(51);
    expect(bank!.lines.at(-1)).toEqual({ name: 'et 10 autres comptes', detail: '', amount: null });
    expect(letter.accounts!.total).toMatch(/60,00\s€ d'avoirs/);
  });

  it('lets other requests through while it is laid out', { timeout: 30_000 }, async () => {
    const many = Array.from({ length: 1000 }, (_, i) =>
      line({ name: `Livret ${i}`, institution: `Banque ${i}` }),
    );
    const letter = composeLetter(
      { holder: 'Bill', fields: FIELDS, accounts: many, today: TODAY },
      'fr',
    );
    const text = vi.spyOn(PDFDocument.prototype, 'text');
    let laidBeforeNextTurn = Infinity;
    setImmediate(() => (laidBeforeNextTurn = text.mock.calls.length));
    await renderLetter(letter);
    expect(laidBeforeNextTurn).toBeLessThan(text.mock.calls.length);
    text.mockRestore();
  });
});

describe('a letter with long unbroken fields', () => {
  it('is laid out without a character-by-character split', { timeout: 30_000 }, async () => {
    const run = 'x'.repeat(4000);
    const fields = { note: run, contacts: run, papers: run, untracked: run, showAmounts: true };
    const letter = composeLetter({ holder: 'Bill', fields, accounts: [], today: TODAY }, 'fr');
    await renderLetter(letter);
    const started = performance.now();
    const pdf = await renderLetter(letter);
    // Measured: 6 s before the breaks, a few hundred ms after.
    expect(performance.now() - started).toBeLessThan(2500);
    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
  });
});

describe('HandOverService', () => {
  async function world() {
    const db = await emptyDatabase();
    await db.seed('User', [
      {
        id: 'u1',
        email: 'bill@example.test',
        username: 'bill',
        passwordHash: 'x',
        firstName: 'Bill',
        lastName: 'Lionnaire',
      },
      { id: 'u2', email: 'eve@example.test', username: 'eve', passwordHash: 'x' },
    ]);
    await db.seed('Account', [
      { id: 'a1', userId: 'u1', name: 'Courant', type: 'checking' },
      { id: 'a2', userId: 'u1', name: 'Livret', type: 'savings' },
      { id: 'b1', userId: 'u2', name: 'Autre', type: 'checking' },
    ]);
    return { db, service: new HandOverService(db.db, new ValuationService(db.db)) };
  }

  it('answers an empty letter before the reader writes one', async () => {
    const { service } = await world();
    expect(await service.get('u1')).toEqual({
      ...FIELDS,
      note: '',
      papers: '',
      updatedAt: null,
      excluded: [],
    });
  });

  it("leaves out the accounts named, and never touches another reader's", async () => {
    const { db, service } = await world();
    await service.save('u1', { ...FIELDS, excluded: ['a2', 'b1'] });
    expect((await service.get('u1')).excluded).toEqual(['a2']);
    expect(await db.db.orm.public.Account.where({ id: 'b1' }).select('inLetter').first()).toEqual({
      inLetter: true,
    });

    const saved = await service.save('u1', { ...FIELDS, note: 'Autre mot', excluded: [] });
    expect(saved.excluded).toEqual([]);
    expect(saved.note).toBe('Autre mot');
  });

  it('prints the letter of the reader asking', async () => {
    const { service } = await world();
    const pdf = await service.letter('u1', 'fr');
    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
  });
});
