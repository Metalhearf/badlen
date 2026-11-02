import { describe, expect, it } from 'vitest';
import type { StatementTemplate } from '@badlen/shared';
import { csvRows, decodeStatement, readStatement, toDay, toDecimal } from './statement-reader';

// Synthetic statements only: invented labels, invented figures.

describe('decodeStatement', () => {
  it('reads UTF-8, drops its BOM, and falls back to Latin-1', () => {
    const utf8 = Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from('Libellé;Débit')]);
    expect(decodeStatement(utf8)).toBe('Libellé;Débit');
    expect(decodeStatement(Buffer.from('Libellé;Crédit', 'latin1'))).toBe('Libellé;Crédit');
  });
});

describe('toDecimal', () => {
  it.each([
    ['1 234,56', ',', '1234.56'],
    ['1 234,56', ',', '1234.56'],
    ['1 234,56 €', ',', '1234.56'],
    ['-12,30', ',', '-12.30'],
    ['+12,30', ',', '12.30'],
    ['1.234,56', ',', '1234.56'],
    ['1,234.56', '.', '1234.56'],
    ['(12,30)', ',', '-12.30'],
    ['12,30-', ',', '-12.30'],
    ['42', ',', '42'],
  ] as const)('%s with %s decimal is %s', (raw, decimal, out) => {
    expect(toDecimal(raw, decimal)).toBe(out);
  });

  it.each(['', 'abc', '12,3,4', '--1'])('refuses %j', (raw) => {
    expect(toDecimal(raw, ',')).toBeNull();
  });
});

describe('toDay', () => {
  it('reads every order a statement writes, and refuses a day the calendar lacks', () => {
    expect(toDay('05/03/2026', 'dmy')).toBe('2026-03-05');
    expect(toDay('05/03/2026', 'mdy')).toBe('2026-05-03');
    expect(toDay('05.03.26', 'dmy')).toBe('2026-03-05');
    expect(toDay("3/5'26", 'mdy')).toBe('2026-03-05');
    expect(toDay('2026-03-05', 'dmy')).toBe('2026-03-05');
    expect(toDay('20260305120000[+1:CET]', 'ymd')).toBe('2026-03-05');
    expect(toDay('05/03/2026 10:12', 'dmy')).toBe('2026-03-05');
    expect(toDay('31/02/2026', 'dmy')).toBeNull();
    expect(toDay('Solde au', 'dmy')).toBeNull();
  });
});

describe('csvRows', () => {
  it('keeps a quoted delimiter, a doubled quote and a quoted line break inside one cell', () => {
    const rows = csvRows('a;"b;c";"say ""hi"""\r\n1;"two\nlines";3\r\n', ';');
    expect(rows).toEqual([
      { row: 1, cells: ['a', 'b;c', 'say "hi"'] },
      { row: 2, cells: ['1', 'two\nlines', '3'] },
    ]);
  });
});

describe('readStatement: CSV', () => {
  const debitCredit = [
    // Padded to the table's width, as banks write them.
    'Compte courant n° 00000;;;;',
    'Période du 01/01/2026 au 31/01/2026;;;;',
    '',
    'Date opération;Date valeur;Libellé;Débit;Crédit',
    '02/01/2026;03/01/2026;BOULANGERIE DU COIN;4,20;',
    '05/01/2026;05/01/2026;VIREMENT SALAIRE;;2 345,67',
    '08/01/2026;08/01/2026;LOYER JANVIER;-850,00;',
    'Solde final;;;;1 491,47',
  ].join('\r\n');

  it('finds the table under a preamble and guesses a French debit/credit layout', () => {
    const read = readStatement(debitCredit);
    expect(read.format).toBe('csv');
    expect(read.template).toEqual<StatementTemplate>({
      delimiter: ';',
      header: true,
      date: 0,
      label: 2,
      amount: null,
      debit: 3,
      credit: 4,
      dateOrder: 'dmy',
      decimal: ',',
    });
    expect(read.lines).toEqual([
      { row: 5, date: '2026-01-02', amount: '-4.20', label: 'BOULANGERIE DU COIN' },
      { row: 6, date: '2026-01-05', amount: '2345.67', label: 'VIREMENT SALAIRE' },
      { row: 7, date: '2026-01-08', amount: '-850.00', label: 'LOYER JANVIER' },
    ]);
    expect(read.unread).toEqual([{ row: 8, reason: 'date', value: 'Solde final' }]);
  });

  it('reads a signed amount column with a point decimal and no header', () => {
    const read = readStatement('2026-02-01,Coffee shop,-3.50\n2026-02-03,Refund,12.00\n');
    expect(read.template).toMatchObject({
      delimiter: ',',
      header: false,
      date: 0,
      label: 1,
      amount: 2,
    });
    expect(read.template?.decimal).toBe('.');
    expect(read.lines.map((l) => l.amount)).toEqual(['-3.50', '12.00']);
  });

  it('follows the template it is given over its own guess', () => {
    const template: StatementTemplate = {
      delimiter: ';',
      header: true,
      date: 1,
      label: 2,
      amount: null,
      debit: 3,
      credit: 4,
      dateOrder: 'dmy',
      decimal: ',',
    };
    const read = readStatement(debitCredit, template);
    expect(read.lines[0]).toMatchObject({ date: '2026-01-03' });
  });
});

describe('readStatement: OFX', () => {
  it('reads SGML OFX, with its entities, comma amounts and statement currency', () => {
    const ofx = [
      'OFXHEADER:100',
      'DATA:OFXSGML',
      '',
      '<OFX><BANKMSGSRSV1><STMTTRNRS><STMTRS><CURDEF>EUR',
      '<BANKTRANLIST>',
      '<STMTTRN><TRNTYPE>DEBIT<DTPOSTED>20260110<TRNAMT>-12,30<FITID>1<NAME>EPICERIE &amp; CIE<MEMO>CARTE 0000',
      '</STMTTRN>',
      '<STMTTRN><TRNTYPE>CREDIT<DTPOSTED>20260112120000[+1:CET]<TRNAMT>100.00<FITID>2<NAME>VIREMENT RECU',
      '</STMTTRN>',
      '<STMTTRN><TRNTYPE>DEBIT<DTPOSTED>2026<TRNAMT>-1.00<NAME>BROKEN',
      '</STMTTRN></BANKTRANLIST></STMTRS></STMTTRNRS></BANKMSGSRSV1></OFX>',
    ].join('\r\n');
    const read = readStatement(ofx);
    expect(read.format).toBe('ofx');
    expect(read.lines).toEqual([
      {
        row: 6,
        date: '2026-01-10',
        amount: '-12.30',
        label: 'EPICERIE & CIE CARTE 0000',
        currency: 'EUR',
      },
      { row: 8, date: '2026-01-12', amount: '100.00', label: 'VIREMENT RECU', currency: 'EUR' },
    ]);
    expect(read.unread).toEqual([{ row: 10, reason: 'date', value: '2026' }]);
  });

  it('reads XML OFX, whose leaf tags close', () => {
    const ofx =
      '<?xml version="1.0"?><?OFX OFXHEADER="200"?><OFX><STMTTRN><DTPOSTED>20260301</DTPOSTED><TRNAMT>-5.00</TRNAMT><NAME>Kiosque</NAME></STMTTRN></OFX>';
    expect(readStatement(ofx).lines).toEqual([
      { row: 1, date: '2026-03-01', amount: '-5.00', label: 'Kiosque' },
    ]);
  });
});

describe('readStatement: QIF', () => {
  it('reads records, the payee first and the memo after it', () => {
    const qif =
      '!Type:Bank\nD15/01/2026\nT-1 234,56\nPGARAGE MODERNE\nMRevision\n^\nD16/01/2026\nT50.00\nMRemboursement\n^\n';
    const read = readStatement(qif);
    expect(read.format).toBe('qif');
    expect(read.lines).toEqual([
      { row: 2, date: '2026-01-15', amount: '-1234.56', label: 'GARAGE MODERNE Revision' },
      { row: 7, date: '2026-01-16', amount: '50.00', label: 'Remboursement' },
    ]);
  });

  it('takes the month first when a day past twelve says so', () => {
    const read = readStatement("!Type:Bank\nD1/15'26\nT-3.00\nPCafe\n^\n");
    expect(read.lines[0]?.date).toBe('2026-01-15');
  });
});
