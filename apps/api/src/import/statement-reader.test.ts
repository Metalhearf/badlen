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

  it('reads a run of quotes after text in linear time, where 150 KB of them took 14 s', () => {
    const t0 = performance.now();
    const [first] = csvRows('a' + '"'.repeat(150_000), ';');
    expect(performance.now() - t0).toBeLessThan(1_000);
    expect(first!.cells[0]).toHaveLength(150_001);
  });

  it('keeps no cell past the last column a template may name', () => {
    const [first] = csvRows(Array(1_000).fill('x').join(';'), ';');
    expect(first!.cells).toHaveLength(256);
  });
});

describe('readStatement: CSV cost', () => {
  it('refuses a file of more than 40 000 rows before reading them as operations', () => {
    expect(() => readStatement('h0;h1;h2\n' + 'x;x;x\n'.repeat(40_000))).toThrow(/20000/);
  });

  it('guesses the columns of a wide table in linear time, where a 48 KB header took 23 s', () => {
    const text = ['q;w;z' + ';k'.repeat(15_997), ...Array(16_000).fill('x')].join('\n');
    const t0 = performance.now();
    readStatement(text);
    expect(performance.now() - t0).toBeLessThan(1_000);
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
      fee: null,
      state: null,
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

  it('reads the date order from every line, and leaves a stored order that disagrees open', () => {
    const early = [...Array(40).keys()].map(
      (i) => `${String((i % 12) + 1).padStart(2, '0')}/01/2026;COFFEE ${i};-1`,
    );
    const csv = ['Date;Label;Amount', ...early, '01/15/2026;COFFEE LATE;-1'].join('\n');
    const read = readStatement(csv);
    expect(read).toMatchObject({ dateOrder: 'mdy', dateOrderSettled: true });
    expect(read.unread).toEqual([]);
    const stored = readStatement(csv, { ...read.template!, dateOrder: 'dmy' });
    expect(stored.dateOrderSettled).toBe(false);
  });

  it('reads the decimal separator from every line, and says when no line settles it', () => {
    const round = [...Array(40).keys()].map((i) => `02/01/2026;TRANSFER ${i};-100`);
    const csv = [
      'Date;Label;Amount',
      ...round,
      '03/01/2026;BAKERY;-12.5',
      '04/01/2026;SALARY;1234.56',
    ].join('\n');
    const read = readStatement(csv);
    expect(read.template?.decimal).toBe('.');
    expect(read.decimalSettled).toBe(true);
    expect(read.lines.slice(-2).map((l) => l.amount)).toEqual(['-12.5', '1234.56']);
    expect(readStatement(['Date;Label;Amount', ...round].join('\n')).decimalSettled).toBe(false);
    expect(readStatement(csv, { ...read.template!, decimal: ',' }).decimalSettled).toBe(false);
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

// Shapes an independent check sent through the import, each once read wrong.
describe('readStatement: the shapes an independent check caught', () => {
  it('subtracts a fee column and skips a row the bank marks reverted', () => {
    const read = readStatement(
      [
        'Type,Started Date,Completed Date,Description,Amount,Fee,Currency,State,Balance',
        'ATM,2026-10-21 11:00:00,2026-10-21 11:00:02,Cash at Guichet Mairie,-60.00,1.20,EUR,COMPLETED,2879.57',
        'CARD_PAYMENT,2026-10-25 10:00:00,,Boutique Annulée,-45.00,0.00,EUR,REVERTED,',
        'CARD_PAYMENT,2026-10-28 18:30:00,2026-10-29 06:00:00,"Brico, Jardin",-129.99,0.00,EUR,COMPLETED,2749.58',
      ].join('\n'),
    );
    expect(read.template).toMatchObject({ date: 1, label: 3, amount: 4, fee: 5, state: 7 });
    expect(read.lines.map(({ date, amount, label }) => [date, amount, label])).toEqual([
      ['2026-10-21', '-61.2', 'Cash at Guichet Mairie'],
      ['2026-10-28', '-129.99', 'Brico, Jardin'],
    ]);
    expect(read.unread).toEqual([{ row: 3, reason: 'state', value: 'REVERTED' }]);
  });

  it('takes the counterparty for the label, never a column of IBANs', () => {
    const read = readStatement(
      [
        '"Booking Date","Value Date","Partner Name","Partner Iban","Type","Payment Reference","Account Name","Amount (EUR)"',
        '"2026-10-01","2026-10-01","SCI Tilia","FR7612345000010000000000101","Debit Transfer","Loyer","Main Account","-850.00"',
        '"2026-10-20","2026-10-20","Bakery","","Presentment","","Main Account","-4.80"',
      ].join('\n'),
    );
    expect(read.template).toMatchObject({ label: 2, amount: 7 });
    expect(read.lines.map((l) => l.label)).toEqual(['SCI Tilia', 'Bakery']);
  });

  it('names a row with no label after the next filled cell and its column', () => {
    const read = readStatement(
      'Date;Libellé;Montant;N° chèque\n05/10/26;CARTE BOULANGERIE;-4,80 €;\n09/10/26;;-120,00 €;0001234\n',
    );
    expect(read.lines.map((l) => l.label)).toEqual(['CARTE BOULANGERIE', 'N° chèque 0001234']);
  });

  it('names the accounts of a file that holds several', () => {
    const statement = (id: string, amount: string) =>
      `<STMTTRNRS><STMTRS><CURDEF>EUR<BANKACCTFROM><BANKID>99999<ACCTID>${id}<ACCTTYPE>CHECKING</BANKACCTFROM>` +
      `<BANKTRANLIST><STMTTRN><DTPOSTED>20261003<TRNAMT>${amount}<NAME>CARTE</STMTTRN></BANKTRANLIST></STMTRS></STMTTRNRS>`;
    const one = readStatement(
      `OFXHEADER:100\n<OFX><BANKMSGSRSV1>${statement('00012345678', '-4.80')}</BANKMSGSRSV1></OFX>`,
    );
    expect(one.accounts).toEqual(['00012345678']);
    const two = readStatement(
      `OFXHEADER:100\n<OFX><BANKMSGSRSV1>${statement('00012345678', '-4.80')}${statement('00087654321', '-212.40')}</BANKMSGSRSV1></OFX>`,
    );
    expect(two.accounts).toEqual(['00012345678', '00087654321']);
  });

  it('says when no date settles the order of a QIF, and reads it in the order it is told', () => {
    const qif = '!Type:Bank\nD10/01/2026\nT-850.00\nPLOYER\n^\nD10/03/2026\nT-4.80\nPCARTE\n^\n';
    const guessed = readStatement(qif);
    expect(guessed).toMatchObject({ dateOrder: 'dmy', dateOrderSettled: false });
    const told = readStatement(qif, null, 'mdy');
    expect(told.lines.map((l) => l.date)).toEqual(['2026-10-01', '2026-10-03']);
    expect(readStatement('!Type:Bank\nD31/10/2026\nT-1\nPX\n^\n').dateOrderSettled).toBe(true);
  });

  it('reads a date padded with spaces around its separators', () => {
    expect(toDay("10/ 1'26", 'mdy')).toBe('2026-10-01');
    const read = readStatement(
      "!Type:Bank\nD10/ 1'26\nT-850.00\nPLOYER\n^\nD10/15'26\nT-1.00\nPX\n^\n",
    );
    expect(read.lines.map((l) => l.date)).toEqual(['2026-10-01', '2026-10-15']);
  });

  it('decodes numeric character references in an OFX', () => {
    const read = readStatement(
      '<?xml version="1.0"?><OFX><STMTTRN><DTPOSTED>20261005</DTPOSTED><TRNAMT>-12.30</TRNAMT><NAME>CAF&#201; DE LA GARE &#x26; FILS</NAME></STMTTRN></OFX>',
    );
    expect(read.lines[0]?.label).toBe('CAFÉ DE LA GARE & FILS');
  });

  it('reads a UTF-16 file saved by a spreadsheet, tabs between its cells', () => {
    const text = 'Date\tLibellé\tMontant\r\n05/10/2026\tÉPICERIE\t-4,80\r\n';
    const le = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(text, 'utf16le')]);
    const be = Buffer.from(le).swap16();
    for (const bytes of [le, be]) {
      const read = readStatement(decodeStatement(bytes));
      expect(read.lines).toEqual([
        { row: 2, date: '2026-10-05', amount: '-4.80', label: 'ÉPICERIE' },
      ]);
    }
  });
});

describe('a date cell with a long run of spaces', () => {
  it('is read in linear time, CSV and QIF alike', () => {
    const run = ' '.repeat(256_000);
    const started = performance.now();
    readStatement(`2026-02-01,Coffee shop,-3.50\n1${run}2,Refund,12.00\n`);
    readStatement(`!Type:Bank\nD1${run}2\nT-3.50\n^\n`);
    expect(performance.now() - started).toBeLessThan(1000);
  });

  it('still drops the padding around a separator', () => {
    expect(toDay("10/ 1'26", 'dmy')).toBe('2026-01-10');
    expect(toDay('05 \t/  03  / 2026', 'dmy')).toBe('2026-03-05');
  });
});
