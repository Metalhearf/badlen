import { describe, it, expect, vi } from 'vitest';
import { ImportService } from './import.service';

/**
 * The journey the night list asked for — create an account, enter a transaction,
 * check the totals follow — turns out to exist only here. The web app has no way to
 * create a transaction at all: no manual form, and nothing in `apps/web/src` calls
 * the `/api/import/*` routes. The one surface that ingests is the public API
 * (`POST /api/v1/import`, scope `transactions:write`), which delegates to
 * `importCanonical` and `reconcile` below. Neither had a test.
 *
 * The faux prisma holds rows in memory rather than asserting on calls, because the
 * numbers under test are differences the service reads back from the store:
 * `imported` is a count before against a count after, and the duplicate handling is
 * the unique (accountId, dedupHash) index doing its job.
 */
interface Row {
  accountId: string;
  date: Date;
  amount: string;
  label: string;
  dedupHash: string;
}

function makeService(opts: { account?: { id: string; name: string } | null; rows?: Row[] } = {}) {
  const rows: Row[] = [...(opts.rows ?? [])];
  const account =
    opts.account === undefined ? { id: 'acc-1', name: 'Compte courant' } : opts.account;

  const prisma = {
    account: { findFirst: vi.fn().mockResolvedValue(account) },
    transaction: {
      findMany: vi.fn(({ where, select }: any) => {
        let out = rows.filter((r) => r.accountId === where.accountId);
        if (where.dedupHash?.in) out = out.filter((r) => where.dedupHash.in.includes(r.dedupHash));
        if (where.date?.gte)
          out = out.filter((r) => r.date >= where.date.gte && r.date <= where.date.lte);
        return Promise.resolve(
          out.map((r) => {
            const picked: Record<string, unknown> = {};
            for (const k of Object.keys(select ?? {})) picked[k] = (r as never)[k];
            return picked;
          }),
        );
      }),
      count: vi.fn(({ where }: any) =>
        Promise.resolve(rows.filter((r) => r.accountId === where.accountId).length),
      ),
      findFirst: vi.fn(({ where }: any) => {
        const mine = rows
          .filter((r) => r.accountId === where.accountId)
          .sort((a, b) => b.date.getTime() - a.date.getTime());
        return Promise.resolve(mine[0] ? { date: mine[0].date } : null);
      }),
      // skipDuplicates on the (accountId, dedupHash) unique index.
      createMany: vi.fn(({ data }: any) => {
        for (const d of data) {
          if (rows.some((r) => r.accountId === d.accountId && r.dedupHash === d.dedupHash))
            continue;
          rows.push(d);
        }
        return Promise.resolve({ count: 0 });
      }),
    },
  };
  const credentials = {};
  const ai = {};
  const svc = new ImportService(prisma as never, credentials as never, ai as never);
  return { svc, prisma, rows };
}

const tx = (date: string, amount: string, label: string) => ({ date, amount, label });

describe("ImportService : le parcours d'ingestion", () => {
  it('importe un lot dans un compte et rend le compte des ecritures ecrites', async () => {
    const { svc, rows } = makeService();
    const res = await svc.importCanonical('u1', 'acc-1', [
      tx('2026-07-01', '-42.50', 'Boulangerie'),
      tx('2026-07-02', '2500.00', 'Salaire'),
    ]);
    expect(res).toEqual({ received: 2, imported: 2, skipped: 0, duplicates: 0 });
    expect(rows).toHaveLength(2);
    // The stored amount is the string it arrived as: a Decimal column, never a float.
    expect(rows.map((r) => r.amount)).toEqual(['-42.50', '2500.00']);
  });

  it('ignore une ecriture deja presente sans la compter comme importee', async () => {
    const { svc } = makeService();
    const lot = [tx('2026-07-01', '-42.50', 'Boulangerie')];
    await svc.importCanonical('u1', 'acc-1', lot);

    const second = await svc.importCanonical('u1', 'acc-1', [
      ...lot,
      tx('2026-07-03', '-10.00', 'Cafe'),
    ]);
    expect(second).toEqual({ received: 2, imported: 1, skipped: 1, duplicates: 1 });
  });

  it("ignore un doublon interne au lot, pas seulement face a l'existant", async () => {
    const { svc, rows } = makeService();
    const res = await svc.importCanonical('u1', 'acc-1', [
      tx('2026-07-01', '-42.50', 'Boulangerie'),
      tx('2026-07-01', '-42.50', 'Boulangerie'),
    ]);
    expect(res.duplicates).toBe(1);
    expect(res.imported).toBe(1);
    expect(rows).toHaveLength(1);
  });

  it('refuse un compte qui n appartient pas a l utilisateur', async () => {
    const { svc } = makeService({ account: null });
    await expect(
      svc.importCanonical('u1', 'acc-autre', [tx('2026-07-01', '-1.00', 'X')]),
    ).rejects.toThrow();
  });

  it('refuse un lot mal forme au lieu d en ecrire une partie', async () => {
    const { svc, rows } = makeService();
    await expect(
      svc.importCanonical('u1', 'acc-1', [{ date: '01/07/2026', amount: 'douze', label: '' }]),
    ).rejects.toThrow();
    expect(rows).toHaveLength(0);
  });
});

describe('ImportService.reconcile : la revue avant ecriture', () => {
  it("n ecrit rien et rend les totaux du lot, l'essai a blanc", async () => {
    const { svc, rows } = makeService();
    const res = await svc.reconcile('u1', 'acc-1', [
      tx('2026-07-02', '2500.00', 'Salaire'),
      tx('2026-07-01', '-42.50', 'Boulangerie'),
      tx('2026-07-03', '-7.50', 'Cafe'),
    ]);
    expect(rows).toHaveLength(0);
    expect(res.totals).toEqual({ inflow: '2500.00', outflow: '-50.00', net: '2450.00' });
    expect(res.range).toEqual({ from: '2026-07-01', to: '2026-07-03' });
    expect(res.new).toBe(3);
    expect(res.duplicates).toBe(0);
  });

  it('annonce le doublon exact et le pose en question', async () => {
    const { svc } = makeService();
    const deja = [tx('2026-07-01', '-42.50', 'Boulangerie')];
    await svc.importCanonical('u1', 'acc-1', deja);

    const res = await svc.reconcile('u1', 'acc-1', [...deja, tx('2026-07-05', '-9.00', 'Cafe')]);
    expect(res.duplicates).toBe(1);
    expect(res.new).toBe(1);
    expect(res.existing.count).toBe(1);
    expect(res.questions.some((q) => q.includes('doublons exacts'))).toBe(true);
  });

  it('signale un quasi-doublon : meme date, meme montant, libelle different', async () => {
    const { svc } = makeService();
    await svc.importCanonical('u1', 'acc-1', [tx('2026-07-01', '-42.50', 'Boulangerie')]);

    const res = await svc.reconcile('u1', 'acc-1', [
      tx('2026-07-01', '-42.50', 'BOULANGERIE PAUL'),
    ]);
    expect(res.duplicates).toBe(0);
    expect(res.fuzzy).toHaveLength(1);
    expect(res.fuzzy[0]!.existingLabels).toEqual(['Boulangerie']);
  });

  it('rend des totaux vides sur un lot vide, sans borner une plage', async () => {
    const { svc } = makeService();
    const res = await svc.reconcile('u1', 'acc-1', []);
    expect(res.totals).toEqual({ inflow: '0.00', outflow: '0.00', net: '0.00' });
    expect(res.range).toEqual({ from: null, to: null });
  });
});
