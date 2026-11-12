import { describe, expect, it, vi } from 'vitest';
import { STATEMENT_MAX_BYTES, type StatementTemplate } from '@badlen/shared';
import { StatementService } from './statement.service';
import { runWithLocale } from '../common/request-locale';

const b64 = (text: string, encoding: BufferEncoding = 'utf8') =>
  Buffer.from(text, encoding).toString('base64');

const CSV = [
  'Date;Libellé;Montant',
  '02/01/2026;Épicerie fine;-4,20',
  '05/01/2026;Virement reçu;1 200,00',
  '06/01/1850;Trop ancien;-1,00',
  'Total;;1 194,80',
].join('\r\n');

function makeService(stored: StatementTemplate | null = null, found = true) {
  const prisma = {
    account: {
      findFirst: vi.fn().mockResolvedValue(found ? { statementTemplate: stored } : null),
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
    },
  };
  const imports = {
    reconcileLines: vi.fn((_u: string, _a: string, lines: unknown[]) =>
      Promise.resolve({ total: lines.length }),
    ),
    importCanonical: vi.fn((_u: string, _a: string, lines: unknown[]) =>
      Promise.resolve({ received: lines.length, imported: lines.length, skipped: 0 }),
    ),
  };
  return { svc: new StatementService(prisma as never, imports as never), prisma, imports };
}

describe('StatementService', () => {
  it('previews a Latin-1 CSV through the dry run, naming the rows it could not take', async () => {
    const { svc, imports, prisma } = makeService();
    const res = await runWithLocale('fr', () =>
      svc.preview('u1', { accountId: 'a1', file: b64(CSV, 'latin1') }),
    );
    expect(prisma.account.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'a1', userId: 'u1' } }),
    );
    expect(imports.reconcileLines).toHaveBeenCalledWith(
      'u1',
      'a1',
      [
        { date: '2026-01-02', amount: '-4.20', label: 'Épicerie fine' },
        { date: '2026-01-05', amount: '1200.00', label: 'Virement reçu' },
      ],
      100,
    );
    expect(res).toMatchObject({
      format: 'csv',
      columns: ['Date', 'Libellé', 'Montant'],
      unread: 2,
    });
    expect(res.template).toMatchObject({ date: 0, label: 1, amount: 2, decimal: ',' });
    expect(res.unreadNamed[0]).toMatch(/^Ligne 4\s?: la date "1850-01-06" sort/);
    expect(res.unreadNamed[1]).toBe('Ligne 5 : "Total" ne se lit pas comme une date.');
  });

  it('reads with the template the account remembers, only for a file of the same header', async () => {
    const stored: StatementTemplate = {
      delimiter: ';',
      header: true,
      date: 0,
      label: 2,
      amount: 1,
      debit: null,
      credit: null,
      dateOrder: 'dmy',
      decimal: ',',
    };
    const same = makeService({ ...stored, columns: ['Date', 'Libellé', 'Montant'] } as never);
    expect((await same.svc.preview('u1', { accountId: 'a1', file: b64(CSV) })).template).toEqual(
      stored,
    );
    // Another shape in the same account is guessed afresh rather than read in the old columns.
    const other = makeService({ ...stored, columns: ['Date', 'Montant', 'Libellé'] } as never);
    const res = await other.svc.preview('u1', { accountId: 'a1', file: b64(CSV) });
    expect(res.template).toMatchObject({ label: 1, amount: 2 });
  });

  it('names an OFX line in another currency as unread instead of counting it as euros', async () => {
    const { svc, imports } = makeService();
    const ofx =
      '<OFX><CURDEF>USD<STMTTRN><DTPOSTED>20260301<TRNAMT>-5.00<NAME>Kiosque</STMTTRN></OFX>';
    const res = await runWithLocale('fr', () =>
      svc.preview('u1', { accountId: 'a1', file: b64(ofx) }),
    );
    expect(imports.reconcileLines).toHaveBeenCalledWith('u1', 'a1', [], 100);
    expect(res.unreadNamed[0]).toMatch(/^Ligne \d+\s?: la devise "USD" n'est pas convertie/);
  });

  it('refuses a file of several accounts, naming them, and writes nothing', async () => {
    const statement = (id: string) =>
      `<STMTRS><BANKACCTFROM><ACCTID>${id}</BANKACCTFROM><STMTTRN><DTPOSTED>20261003<TRNAMT>-1.00<NAME>X</STMTTRN></STMTRS>`;
    const { svc, imports } = makeService();
    const file = b64(
      `OFXHEADER:100\n<OFX>${statement('00012345678')}${statement('00087654321')}</OFX>`,
    );
    await expect(svc.commit('u1', { accountId: 'a1', file })).rejects.toThrow(
      /00012345678, 00087654321/,
    );
    expect(imports.importCanonical).not.toHaveBeenCalled();
  });

  it('remembers the template of a CSV once imported, and nothing for an OFX', async () => {
    const csv = makeService();
    const res = await csv.svc.commit('u1', { accountId: 'a1', file: b64(CSV) });
    expect(res).toMatchObject({ imported: 2, unread: 2 });
    expect(csv.prisma.account.updateMany).toHaveBeenCalledWith({
      where: { id: 'a1', userId: 'u1' },
      data: {
        statementTemplate: expect.objectContaining({
          delimiter: ';',
          amount: 2,
          columns: ['Date', 'Libellé', 'Montant'],
        }),
      },
    });

    const ofx = makeService();
    await ofx.svc.commit('u1', {
      accountId: 'a1',
      file: b64('<OFX><STMTTRN><DTPOSTED>20260301<TRNAMT>-5.00<NAME>Kiosque</STMTTRN></OFX>'),
    });
    expect(ofx.prisma.account.updateMany).not.toHaveBeenCalled();
  });

  it('cuts a crafted header before keeping it, and a long label to what a line holds', async () => {
    const extra = Array.from({ length: 400 }, (_, i) => `x${i}`.repeat(100));
    const file = b64(
      [
        ['Date', 'Libellé', 'Montant', ...extra].join(';'),
        `02/01/2026;${'L'.repeat(300)};-4,20${';'.repeat(extra.length)}`,
      ].join('\n'),
    );
    const first = makeService();
    await first.svc.commit('u1', { accountId: 'a1', file });
    const { statementTemplate } = first.prisma.account.updateMany.mock.calls[0]![0].data;
    expect(statementTemplate.columns).toHaveLength(256);
    expect(Math.max(...statementTemplate.columns.map((c: string) => c.length))).toBe(120);
    const [[, , lines]] = first.imports.importCanonical.mock.calls;
    expect(lines).toEqual([expect.objectContaining({ label: 'L'.repeat(200) })]);

    // The cut header still recognises the file it was cut from.
    const again = makeService(statementTemplate);
    await again.svc.commit('u1', { accountId: 'a1', file });
    expect(again.imports.importCanonical).toHaveBeenCalledOnce();
  });

  it('refuses a file it cannot use, and writes nothing', async () => {
    const { svc, imports } = makeService();
    const refusal = (file: string) => svc.commit('u1', { accountId: 'a1', file });
    await expect(refusal(b64('just;two\ncolumns;here'))).rejects.toThrow(
      /trois colonnes|three columns/,
    );
    await expect(refusal(b64('Date;Libellé;Montant\nx;y;z'))).rejects.toThrow(
      /rien n'a été écrit|nothing was written/,
    );
    await expect(refusal(Buffer.alloc(STATEMENT_MAX_BYTES + 1).toString('base64'))).rejects.toThrow(
      /Mo au plus|MB at most/,
    );
    const many = ['Date;Libellé;Montant', ...Array(20_001).fill('02/01/2026;Café;-1,00')].join(
      '\n',
    );
    await expect(refusal(b64(many))).rejects.toThrow(/20000/);
    expect(imports.importCanonical).not.toHaveBeenCalled();
  });

  it("answers 404 on another reader's account", async () => {
    const { svc } = makeService(null, false);
    await expect(svc.preview('u1', { accountId: 'theirs', file: b64(CSV) })).rejects.toThrow();
  });
});
