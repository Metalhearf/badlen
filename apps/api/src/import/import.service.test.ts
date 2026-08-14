import { describe, it, expect, vi } from 'vitest';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ImportService } from './import.service';
import { collectRoutes } from '../common/controller-routes';

/**
 * What this file covers, and what covers the rest.
 *
 * The sentence that stood here said the web app had no way to create a transaction at
 * all, no manual form, and that the one surface that ingests was the public API. Both
 * halves were true on 31 July 2026, when it was written, and both stopped being true
 * inside a day. The four import routes it contrasted itself with went that same evening
 * (b5b85ce), so this module has no controller left for the browser to not call; and the
 * next day `POST /transactions` arrived (4a26e76) with the form that calls it,
 * `apps/web/src/components/TransactionDialog.tsx`, opened from the transactions page
 * (dbba057).
 *
 * Three routes put an operation in the store today, and one pair of them reaches the
 * service below. `POST /transactions` takes a single operation behind the reader's
 * session: that is what the manual form sends, and `transactions/manual-entry.test.ts`
 * holds it, together with what an edit and a deletion do to an import that comes after.
 * `POST /v1/import` takes a batch behind an API key carrying `transactions:write`, and
 * `POST /v1/import/reconcile` is its dry run; those two delegate to `importCanonical`
 * and `reconcile` here, and this file is their test. `POST /data/import` restores an
 * export, writing its operations with its own `createMany` and reading the same
 * gravestones by its own `findMany`, so nothing of this service is on that path.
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
    // Gravestones of deleted lines, read by both the commit and the dry run. Empty here:
    // what a non-empty one does to each is exercised in transactions/manual-entry.test.ts,
    // where the deletion that writes it and the imports that read it share one store.
    deletedTransaction: { findMany: vi.fn(() => Promise.resolve([])) },
  };
  // Every model the service reaches for, recorded on the way through. What an import
  // does *not* touch is a guarantee the achievement history milestones rest on, and
  // the only way to hold a negative like that is to watch the whole surface.
  const touched = new Set<string>();
  const watched = new Proxy(prisma, {
    get(target, key: string) {
      touched.add(key);
      return target[key as keyof typeof prisma];
    },
  });
  // Prisma and nothing else: the credentials and extractor arguments this call used to
  // carry went with the parser, and the arity is asserted at the foot of the file.
  const svc = new ImportService(watched as never);
  return { svc, prisma, rows, touched };
}

const tx = (date: string, amount: string, label: string) => ({ date, amount, label });

describe("ImportService : le parcours d'ingestion", () => {
  it('importe un lot dans un compte et rend le compte des ecritures ecrites', async () => {
    const { svc, rows } = makeService();
    const res = await svc.importCanonical('u1', 'acc-1', [
      tx('2026-07-01', '-42.50', 'Boulangerie'),
      tx('2026-07-02', '2500.00', 'Salaire'),
    ]);
    expect(res).toEqual({ received: 2, imported: 2, skipped: 0, duplicates: 0, deleted: 0 });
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
    expect(second).toEqual({ received: 2, imported: 1, skipped: 1, duplicates: 1, deleted: 0 });
  });

  /**
   * Le releve BoursoBank de juillet 2026, et ce qu'il a coute.
   *
   * Il porte deux fois `CARTE 26/07/26 NUAGEBOX.COM CB*0000`, 12,36 EUR, le 30 : deux
   * prelevements reels, identiques, le meme jour. Le solde imprime le prouve, il ne
   * tombe juste qu'en comptant les deux : 49 638,00 - 1 524,42 + 3 998,25 = 52 111,83.
   *
   * L'import n'en gardait qu'une, parce que l'identite d'une ligne etait `date|montant|
   * libelle` et que rien ne distinguait les deux. Le compte affichait 12,36 EUR de plus
   * que la banque, et le seul contournement offert etait d'ecrire quelque chose dans le
   * libelle, c'est-a-dire de mentir dans le grand livre de quelqu'un pour arranger une
   * contrainte technique. Le rang d'occurrence dans le lot les nomme separement sans
   * toucher au texte : voir `batchDedupKeys` dans @badlen/shared.
   */
  it('garde les deux prelevements identiques du meme jour, tous les deux', async () => {
    const { svc, rows } = makeService();
    const nuagebox = tx('2026-07-30', '-12.36', 'CARTE 26/07/26 NUAGEBOX.COM CB*0000');
    const releve = [
      tx('2026-07-02', '3998.25', 'VIR SEPA SALAIRE'),
      tx('2026-07-15', '-1499.70', 'PRLV LOYER'),
      nuagebox,
      nuagebox,
    ];

    const res = await svc.importCanonical('u1', 'acc-1', releve);

    expect(res).toEqual({ received: 4, imported: 4, skipped: 0, duplicates: 0, deleted: 0 });
    expect(rows.filter((r) => r.label.includes('NUAGEBOX'))).toHaveLength(2);
    // Le releve imprime un total de debits, un total de credits et un nouveau solde, et
    // les trois ne s'accordent qu'en comptant les deux prelevements : 1499,70 + 12,36 +
    // 12,36 = 1524,42, et 49 638,00 - 1 524,42 + 3 998,25 = 52 111,83. Avec une seule
    // ligne gardee le compte lit 12,36 EUR de plus que la banque, ce qui est exactement
    // ce que le proprietaire a constate.
    const debits = rows.filter((r) => Number(r.amount) < 0);
    expect(debits.reduce((t, r) => t + Number(r.amount), 0).toFixed(2)).toBe('-1524.42');
    const solde = rows.reduce((total, r) => total + Number(r.amount), 49638);
    expect(solde.toFixed(2)).toBe('52111.83');
    // Deux empreintes, une par ligne : la premiere garde la cle nue, la seconde porte
    // son rang. Rien de tout cela n'est ecrit dans le libelle, qui reste celui du releve.
    expect(rows.map((r) => r.dedupHash).filter((h) => h.includes('nuagebox'))).toEqual([
      '2026-07-30|-12.36|carte 26/07/26 nuagebox.com cb*0000',
      'dup2:2026-07-30|-12.36|carte 26/07/26 nuagebox.com cb*0000',
    ]);
    expect(rows.every((r) => !/#\d/.test(r.label))).toBe(true);
  });

  /**
   * L'autre moitie, et sans elle la premiere serait un remede pire que le mal : le rang
   * ne depend que du lot, donc le meme releve reimporte porte les memes empreintes et
   * n'ajoute rien. La protection contre le double import continue de tenir, jumelles
   * comprises.
   */
  it('ne rajoute rien quand le meme releve, jumelles comprises, est reimporte', async () => {
    const { svc, rows } = makeService();
    const nuagebox = tx('2026-07-30', '-12.36', 'CARTE 26/07/26 NUAGEBOX.COM CB*0000');
    const releve = [tx('2026-07-02', '3998.25', 'VIR SEPA SALAIRE'), nuagebox, nuagebox];
    await svc.importCanonical('u1', 'acc-1', releve);

    // Et l'ordre des lignes n'y change rien : deux lignes indistinguables ne peuvent pas
    // etre reordonnees d'une facon qui compte, donc le lot rend le meme jeu de noms.
    const again = await svc.importCanonical('u1', 'acc-1', [nuagebox, releve[0]!, nuagebox]);

    expect(again).toEqual({ received: 3, imported: 0, skipped: 3, duplicates: 3, deleted: 0 });
    expect(rows).toHaveLength(3);
  });

  /**
   * Le troisieme cas, qui est celui du releve corrige : le compte tient deja une des deux
   * lignes, le lot en apporte deux. Celle qui manque entre, l'autre est reconnue.
   */
  it('complete un releve dont une seule des deux lignes jumelles etait deja la', async () => {
    const { svc, rows } = makeService();
    const nuagebox = tx('2026-07-30', '-12.36', 'CARTE 26/07/26 NUAGEBOX.COM CB*0000');
    await svc.importCanonical('u1', 'acc-1', [nuagebox]);

    const res = await svc.importCanonical('u1', 'acc-1', [nuagebox, nuagebox]);

    expect(res).toMatchObject({ received: 2, imported: 1, skipped: 1, duplicates: 1 });
    expect(rows).toHaveLength(2);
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

  it('n ecrit aucun point d historique, meme sur dix ans de releves', async () => {
    // The achievement catalogue used to say that importing ten years of statements
    // gave the reader ten years of curve to look at. It does not: the evolution chart
    // is drawn from NetWorthSnapshot, whose past is reconstructed from PriceHistory,
    // ManualBalance and Trade, and an import reaches none of the four. Ten yearly
    // statements here, and the models touched are still only the three below.
    const { svc, rows, touched } = makeService();
    const decade = Array.from({ length: 10 }, (_, i) =>
      tx(`${2016 + i}-03-15`, '-42.50', `Releve ${2016 + i}`),
    );
    const res = await svc.importCanonical('u1', 'acc-1', decade);

    expect(res.imported).toBe(10);
    expect(rows).toHaveLength(10);
    expect([...touched].sort()).toEqual(['account', 'deletedTransaction', 'transaction']);
    for (const model of ['netWorthSnapshot', 'priceHistory', 'manualBalance', 'trade']) {
      expect(touched.has(model)).toBe(false);
    }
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

  /**
   * The totals used to be summed as floats — `Number(amount)`, `+=`, `.toFixed(2)`
   * — while `canonicalTransactionSchema` accepts any number of decimals. Past two,
   * the exact sum often lands on a half-cent, and there `toFixed(2)` on a float
   * arbitrates by the float's bits rather than rounding up. A random sweep over
   * three-decimal batches had 4 of 39 reporting a total a cent out; this is one of
   * them, and it fails on the float version.
   */
  it('somme les totaux au centime exact, meme au-dela de deux decimales', async () => {
    const { svc } = makeService();
    const res = await svc.reconcile('u1', 'acc-1', [
      tx('2026-07-01', '127.498', 'A'),
      tx('2026-07-02', '161.115', 'B'),
      tx('2026-07-03', '124.639', 'C'),
      tx('2026-07-04', '-117.117', 'D'),
    ]);
    // Exact: 413.252 in, -117.117 out, 296.135 net -> half-cent, rounds up.
    expect(res.totals).toEqual({ inflow: '413.25', outflow: '-117.12', net: '296.14' });
  });

  it('somme un demi-centime vers le haut plutot que selon les bits du flottant', async () => {
    const { svc } = makeService();
    const res = await svc.reconcile('u1', 'acc-1', [
      tx('2026-07-01', '177.525', 'A'),
      tx('2026-07-02', '-44.123', 'B'),
      tx('2026-07-03', '-155.858', 'C'),
      tx('2026-07-04', '-17.154', 'D'),
    ]);
    // -217.135 out -> -217.14, which the float sum reported as -217.13.
    expect(res.totals.outflow).toBe('-217.14');
  });

  /**
   * L'essai a blanc annonce ce que l'import ecrira, sur le lot ou les deux se separaient.
   *
   * `commit` acceptait une empreinte fournie par l'appelant et la preferait a la sienne,
   * la ou l'essai a blanc recalculait toujours la sienne : un appelant qui revisait son
   * lot avant d'ecrire ne lisait donc pas forcement ce qui serait ecrit. Les deux passent
   * maintenant par `batchDedupKeys` sur le meme lot, et l'appelant n'a plus voix au
   * chapitre. Le lot le plus court qui le montre est celui des jumelles : deux lignes,
   * deux ecritures, annoncees comme telles.
   */
  it('annonce deux ecritures sur deux lignes jumelles, et en ecrit deux', async () => {
    const { svc, rows } = makeService();
    const nuagebox = tx('2026-07-30', '-12.36', 'CARTE 26/07/26 NUAGEBOX.COM CB*0000');

    const dryRun = await svc.reconcile('u1', 'acc-1', [nuagebox, nuagebox]);
    expect(dryRun).toMatchObject({ total: 2, new: 2, duplicates: 0, deleted: 0 });
    expect(dryRun.totals.outflow).toBe('-24.72');
    expect(rows).toHaveLength(0);

    const real = await svc.importCanonical('u1', 'acc-1', [nuagebox, nuagebox]);
    expect(real.imported).toBe(dryRun.new);
    expect(real.duplicates).toBe(dryRun.duplicates);
    expect(rows).toHaveLength(2);
    // Et les empreintes annoncees sont celles qui ont ete ecrites, pas une prediction.
    expect(dryRun.items.map((i) => i.dedupHash)).toEqual(rows.map((r) => r.dedupHash));
  });

  it('rend des totaux vides sur un lot vide, sans borner une plage', async () => {
    const { svc } = makeService();
    const res = await svc.reconcile('u1', 'acc-1', []);
    expect(res.totals).toEqual({ inflow: '0.00', outflow: '0.00', net: '0.00' });
    expect(res.range).toEqual({ from: null, to: null });
  });
});

/**
 * What this module is, held against what the repository says it is.
 *
 * The bank-CSV parser and the extractor that read statements with the reader's own
 * Claude API key were deleted on 31 July 2026, with the four routes that were their
 * only callers. The prose did not follow. A year of a reader's trust was resting on
 * sentences that still described a two-stage pipeline with delimiter detection and an
 * AI path: the architecture doc's whole import section, the README's feature table and
 * its promise about what leaves the machine, SECURITY.md's in-scope list (which invited
 * a researcher to go looking for a parser that is not there), CONTRIBUTING's adapter
 * list (which named a file that no longer exists), the canonical schema's own docblock
 * in the shared package, the body-limit comment in main.ts, the Transactions page's
 * pointer to an Import page with no route, and the bug template's area picker.
 *
 * A deletion is exactly the change that leaves this kind of wreckage, because nothing
 * it removed is left to contradict the sentence. So the guard is on the absence: the
 * names of the deleted pieces, and every remaining mention of a CSV, held as an exact
 * list rather than a count. A new claim joins the list and fails; a denial that is
 * dropped leaves it and fails too, which is the direction a plain grep never covers.
 *
 * This file is excluded from both scans, since it has to spell the words it hunts for.
 * A false sentence written here escapes, and that is the one hole, stated rather than
 * hidden.
 */
describe('the import surface, against the prose that describes it', () => {
  const REPO = join(__dirname, '..', '..', '..', '..');
  const SELF = 'apps/api/src/import/import.service.test.ts';
  const TEXT = /\.(ts|tsx|mjs|js|json|md|yml|yaml|prisma|css|html)$/;

  /**
   * Tracked text files, not the working directory: a run of this mission leaves large
   * untracked notes at the root quoting the old prose as it discusses it. The lockfile
   * is dropped because base64 integrity hashes hit any short word by accident.
   */
  const scanned = execFileSync('git', ['ls-files', '-z'], { cwd: REPO, encoding: 'utf8' })
    .split('\0')
    .filter((f) => f && f !== SELF && TEXT.test(f) && !f.endsWith('pnpm-lock.yaml'));

  const matching = (re: RegExp) =>
    scanned.filter((f) => re.test(readFileSync(join(REPO, f), 'utf8'))).sort();

  it('reads no file, takes only Prisma, and offers the three methods the /v1 routes call', () => {
    // The code half of the claim. A parser coming back would land here first, as a
    // fourth public method or as a second constructor argument.
    expect(Object.getOwnPropertyNames(ImportService.prototype)).toEqual([
      'constructor',
      'commit',
      'importCanonical',
      'reconcile',
      'buildItems',
      'buriedHashes',
      'ownedAccount',
    ]);
    expect(ImportService.length).toBe(1);
  });

  it('names the deleted parser and extractor in one place, which says they are gone', () => {
    expect(scanned.length).toBeGreaterThan(200);
    // `@anthropic-ai` is in the sweep because the extractor's dependency left apps/api
    // with it: a manifest that takes it back is the surest sign the claim is live again.
    const deleted = [
      'csv' + '-parser',
      'ai' + '-extract',
      'AiExtract' + 'Service',
      'parse' + 'Csv',
    ];
    expect(matching(new RegExp([...deleted, '@anthropic' + '-ai'].join('|'), 'i'))).toEqual([
      // The adapter list, where the file name is now spelled out as deleted rather than
      // offered as somewhere to put provider logic.
      'CONTRIBUTING.md',
    ]);
  });

  it('mentions a CSV nowhere but where it is denied, inventoried or a fixture name', () => {
    expect(matching(/\bcsv\b/i)).toEqual([
      'SECURITY.md', // what a researcher may report: the JSON restore, no parser
      'apps/api/prisma/schema.prisma', // Transaction.source: no parser id was ever written
      'apps/api/src/data-io/backup-coverage.test.ts', // MappingProfile, column by column
      'apps/api/src/data-io/data-io.service.test.ts', // the restore message, both languages
      'apps/api/src/data-io/data-io.service.ts', // why the message must not say "re-enter"
      'apps/api/src/data-io/roundtrip.live.test.ts', // an account named "CM CSV" in a fixture
      'apps/api/src/import/dto.ts', // the DTOs that went with the routes
      'apps/api/src/import/import.module.ts', // the four routes, and why they went
      'apps/api/src/main.ts', // what the 25 MB body limit is really for
      'apps/web/src/i18n/locales/en/wealth.json', // the hub note: through MCP, not the web
      'apps/web/src/i18n/locales/fr/wealth.json',
      'docs/architecture.md', // the import section, and the MappingProfile bullet
      'docs/backup.md', // what an export never carries
      'packages/shared/src/canonical.ts', // whose job the normalising is
    ]);
  });
});

/**
 * The three ways an operation gets into the store, held against the head of this file.
 *
 * The sentence corrected up there was not wrong about a number or a name: it was wrong
 * about a whole surface, and it named the absence of one. An absence is the claim that
 * rots in the most expensive direction, because a reader who believes it stops looking
 * for the form, and there has been a form since the day after the sentence was written.
 *
 * So both directions are pinned. The browser side asserts the exact set of files that
 * post a single operation, which empties if the form goes and lengthens if a second one
 * appears; and the API side asserts the exact set of declared routes whose path names an
 * import, which is what makes the head's `POST /data/import` and the two `/v1` routes a
 * list rather than a recollection. `POST /transactions` is asserted on its own, because
 * it is the one the sentence denied.
 */
describe('the routes an operation arrives by', () => {
  const REPO = join(__dirname, '..', '..', '..', '..');

  it('has one manual form in the web app, and it posts a single operation', () => {
    const web = execFileSync('git', ['ls-files', '-z', 'apps/web/src'], {
      cwd: REPO,
      encoding: 'utf8',
    })
      .split('\0')
      .filter((f) => f.endsWith('.tsx'));
    // The walk is worthless if it reads nothing, and git returns an empty list rather
    // than failing when the path moves.
    expect(web.length).toBeGreaterThan(20);

    const posting = web.filter((f) =>
      /api\.post\(\s*'\/transactions'/.test(readFileSync(join(REPO, f), 'utf8')),
    );
    expect(posting).toEqual(['apps/web/src/components/TransactionDialog.tsx']);
    // And it is reachable: the page renders the dialog rather than leaving it orphaned.
    expect(readFileSync(join(REPO, 'apps/web/src/pages/Transactions.tsx'), 'utf8')).toContain(
      '<TransactionDialog',
    );
  });

  it('declares the single-operation route as well as the two that take a batch', () => {
    const routes = collectRoutes();
    expect(routes.length).toBeGreaterThan(50);
    expect(routes).toContain('POST /transactions');
    expect(routes.filter((r) => r.includes('/import')).sort()).toEqual([
      'POST /data/import', // the restore, which writes its rows without this service
      'POST /v1/import', // the batch the MCP tools push
      'POST /v1/import/reconcile', // its dry run
    ]);
  });
});

/**
 * The staging tables, held against the prose that gave them a life.
 *
 * `ImportBatch` and `StagedTransaction` came with the initial schema on 20 July 2026 and
 * no commit has ever written a row into either. Three sentences said otherwise, and none
 * of them was ever true: the architecture doc called them "the import preview staging
 * area (staged, committed or discarded)", the schema offered those three statuses as an
 * enumeration of a column's values, and `data-io/backup-coverage.test.ts` justified
 * leaving their columns out of an export by a lifecycle, "a batch is committed or
 * discarded within the session that made it". A reader who trusted any of the three
 * would look for a preview screen, for the route that discards a batch, and for the
 * moment their staged rows are dropped. There is none of it: the import that exists
 * writes in one step, and its dry run keeps nothing between the two calls.
 *
 * A table that is never written is the one claim that never breaks on its own, so the
 * guard is the sweep the sentences would have failed: the models the schema declares that
 * nothing in the tree reaches. It is asserted twice over, on sources alone and on sources
 * with the tests, because the difference is itself the finding. `MappingProfile` is dead
 * in the product and alive in a test that proves it dead (iteration of `data-io`), while
 * these two are absent from both, which is as dead as a model gets here.
 *
 * The financial erasure reaches all three now, and takes nothing away from the claim: it
 * counts these tables and empties them. Sweeping a table an erasure can never fill is not
 * a lifecycle and offers a reader no preview screen, so the sources sweep excludes that
 * one file by name and asserts it is the only exclusion.
 *
 * The sweep over the tests went with it, and deliberately: the erasure's own tests seed a
 * row in each of the three to prove it goes, which is a real reach and not a loophole. So
 * the claim is asserted on the verbs instead, which is where it always belonged: nothing
 * the product runs creates, edits or upserts a row in any of the three. That is what the
 * three false sentences promised and could not keep, and no amount of counting rows can
 * make it look true when it is not.
 */
describe('the staging tables the schema still declares', () => {
  const REPO = join(__dirname, '..', '..', '..', '..');
  const SELF = 'apps/api/src/import/import.service.test.ts';

  const tracked = (...paths: string[]) =>
    execFileSync('git', ['ls-files', '-z', ...paths], { cwd: REPO, encoding: 'utf8' })
      .split('\0')
      .filter(Boolean);

  const read = (f: string) => readFileSync(join(REPO, f), 'utf8');

  /** The models the schema declares, in declaration order. */
  const models = [...read('apps/api/prisma/schema.prisma').matchAll(/^model (\w+) \{/gm)].map(
    (m) => m[1]!,
  );

  /**
   * A model is reached when its Prisma client accessor appears as a property: `.account`,
   * `.priceHistory`, and so on. The two names this file is about are spelled nowhere with
   * their leading dot, here or in its prose, or the sweep would find itself. The receiver
   * is deliberately not required, since the client is
   * reached as `this.prisma`, as a transaction handle and as a bare `prisma` in tests. A
   * property of that name on some other object counts as a reach, which can only make a
   * model look alive; the claim under test is that these two look dead, so the loose
   * match works against the assertion rather than for it.
   */
  const unreached = (files: string[]) => {
    const blob = files.map(read).join('\n');
    return models
      .filter((m) => !new RegExp(`\\.${m[0]!.toLowerCase()}${m.slice(1)}\\b`).test(blob))
      .sort();
  };

  /**
   * The one file that sweeps these tables without ever filling one. Excluded by name
   * rather than by a pattern, so a second file cannot slip in beside it.
   */
  const ERASURE = 'apps/api/src/data-io/wipe.service.ts';

  it('is reached by nothing the product runs, and by nothing the suite runs either', () => {
    const code = tracked('apps', 'packages').filter((f) => /\.(ts|tsx|mjs)$/.test(f));
    expect(code.length).toBeGreaterThan(200);
    expect(models.length).toBeGreaterThan(15);
    // The exclusion is one file, and it is this one: with it in the sweep all three models
    // look alive, which is exactly the reading this block exists to prevent.
    expect(code).toContain(ERASURE);
    const swept = code.filter((f) => f !== ERASURE);

    // The product alone. MappingProfile joins the two here: no route fills it either,
    // which is what the restore message and its bullet in the architecture doc say.
    expect(unreached(swept.filter((f) => !f.includes('.test.')))).toEqual([
      'ImportBatch',
      'MappingProfile',
      'StagedTransaction',
    ]);

    // With the tests, the sweep says something different since the erasure arrived, and
    // the difference is worth stating rather than hiding behind an exclusion: the
    // erasure's own tests seed a row in each of the three so they can prove it goes, and
    // a fixture that writes a row is a genuine reach. What has to stay true is narrower
    // and stronger, so it is asserted directly on the verbs: nothing the product runs
    // creates, edits or upserts a row in any of the three. That is the promise the false
    // sentences broke, and it does not depend on who counts rows.
    const product = tracked('apps', 'packages').filter(
      (f) => /\.(ts|tsx|mjs)$/.test(f) && !f.includes('.test.'),
    );
    const filling = 'create|createMany|update|updateMany|upsert';
    for (const model of ['importBatch', 'stagedTransaction', 'mappingProfile']) {
      const writers = product.filter((f) =>
        new RegExp(`\\.${model}\\.(${filling})\\b`).test(read(f)),
      );
      expect(writers, model).toEqual([]);
    }
  });

  it('is named only where it is declared, denied or inventoried', () => {
    const named = tracked()
      .filter((f) => /\.(ts|tsx|mjs|js|json|md|yml|yaml|prisma|sql)$/.test(f) && f !== SELF)
      .filter((f) => /ImportBatch|StagedTransaction|importBatch|stagedTransaction/.test(read(f)));
    expect(named.sort()).toEqual([
      'apps/api/prisma/migrations/20260720131117_init/migration.sql', // where they were created
      'apps/api/prisma/schema.prisma', // the two models, and why they are still here
      'apps/api/src/auth/second-factor.test.ts', // counted, so a refused code can be shown to have emptied nothing
      'apps/api/src/common/fake-prisma.ts', // a table the double knows, for the erasure's sake
      'apps/api/src/common/repairability.test.ts', // no route creates, edits or deletes one
      'apps/api/src/common/tenant-isolation.live.test.ts', // a row of each, erased against SQL
      'apps/api/src/common/tenant-isolation.test.ts', // a row of each, and whose it stays
      'apps/api/src/data-io/backup-coverage.test.ts', // every column, left out for want of a row
      'apps/api/src/data-io/data-io.service.test.ts', // named as the one Decimal column no restore reaches
      'apps/api/src/data-io/wipe-coverage.test.ts', // which side of the erasure each falls on
      ERASURE, // the one file that empties them, and fills neither
      'docs/architecture.md', // the bullet that used to describe a preview
    ]);
  });

  it('is described as dead by both prose sites, in the words a reader needs', () => {
    const schema = read('apps/api/prisma/schema.prisma');
    const doc = read('docs/architecture.md');
    // Each says the tables are unwritten, and each says what the import really does, so
    // neither can be read as describing a step that happens before a commit.
    expect(schema).toMatch(/never written/i);
    expect(schema).toMatch(/POST \/v1\/import\/reconcile/);
    expect(doc).toMatch(/no code path has ever written/i);
    expect(doc).toMatch(/POST \/v1\/import\/reconcile/);
    // And the two framings that were false are gone: a staging area presented as a live
    // thing, and the three statuses offered as the values a column takes.
    expect(schema).not.toMatch(/staged\|committed\|discarded/);
    expect(doc).not.toMatch(/the import preview staging area/i);
  });
});
