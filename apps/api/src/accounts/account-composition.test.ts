import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MAX_STACK_BANDS } from '@badlen/shared';
import { FakePrisma } from '../common/fake-prisma';
import { AccountPerformanceService } from './account-performance.service';

/**
 * A category's curve taken apart into the accounts filed under it.
 *
 * The reader asks it of Livrets ("which of these is the LDDS and which the LEP") and of
 * Actions & Fonds ("how much of this is the PEA and how much the life insurance"), and
 * the stored history cannot answer: a point breaks a day down by category and by nothing
 * finer. So the accounts are valued, and the two things that makes it safe are what this
 * file holds to.
 *
 * **The bands must be the curve.** Not a plausible decomposition of it: the sum of the
 * bands has to be the figure drawn above them, and each band has to be the very curve the
 * reader meets one click down on that account's own Performance tab. Both come from the
 * same valuer -- that is the design -- and this file asserts it rather than trusting it,
 * because the day a second rule creeps into either half, a reader following a total down
 * three levels meets three numbers.
 *
 * **A band that says nothing must not be drawn.** A closed account settled to zero, an
 * account that never carried anything: those are dead rows in a legend the reader reads
 * their own figures in. And the one that would actually lie -- a closed account whose last
 * typed figure was not zero, held flat for ever after -- has to say so.
 */

const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);

/** The columns of an account this walk reads, with the ones a band names. */
const account = (
  id: string,
  type: string,
  extra: { name?: string; institution?: string | null; archivedAt?: Date | null } = {},
) => ({
  id,
  userId: 'alice',
  name: extra.name ?? id,
  type,
  currency: 'EUR',
  institution: extra.institution ?? null,
  archivedAt: extra.archivedAt ?? null,
  createdAt: day('2020-01-01'),
});

const balance = (id: string, accountId: string, date: string, amount: string) => ({
  id,
  accountId,
  date: day(date),
  balance: amount,
});

/**
 * The four passbooks of a reader who closed three of them, which is the shape a real
 * savings category comes in: one alive, one settled before it was archived, one archived
 * with money still stated on it, and one that never held anything at all.
 */
function passbooks() {
  const db = new FakePrisma();
  db.seed('user', [{ id: 'alice', email: 'a@b.test', role: 'user' }]);
  db.seed('account', [
    account('acc-live', 'savings', { name: 'Livret A', institution: 'Banque du Toucan' }),
    account('acc-settled', 'savings', {
      name: 'Livret A',
      institution: 'Banque du Martinet',
      archivedAt: day('2026-03-01'),
    }),
    account('acc-left', 'savings', {
      name: 'PEL',
      institution: 'Banque du Martinet',
      archivedAt: day('2026-04-01'),
    }),
    account('acc-empty', 'savings', { name: 'LEP' }),
  ]);
  db.seed('manualBalance', [
    balance('b1', 'acc-live', '2026-01-01', '24452'),
    balance('b2', 'acc-live', '2026-02-01', '24979'),
    // Emptied on the way out: its band falls to zero and tells no story at all.
    balance('b3', 'acc-settled', '2026-01-01', '3000'),
    balance('b4', 'acc-settled', '2026-02-15', '0'),
    // Archived with a figure still on it: from 16 February this band is a memory.
    balance('b5', 'acc-left', '2026-01-01', '1200'),
    balance('b6', 'acc-left', '2026-02-15', '1500'),
  ]);
  return new AccountPerformanceService(db.client());
}

/** The days a caller would be drawing: the first of each month of a short window. */
const DATES = ['2026-01-01', '2026-02-01', '2026-03-01', '2026-04-01', '2026-05-01'];

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(day('2026-05-15'));
});
afterEach(() => {
  vi.useRealTimers();
});

describe('Les bandes d une categorie', () => {
  it('nomme un compte par son nom et son etablissement, jamais par son nom seul', async () => {
    // Two "Livret A" in one category is ordinary, and the name alone would draw the same
    // row twice. The two columns travel apart so the drawing joins them; what matters
    // here is that both are sent.
    const res = await passbooks().compositionOf('alice', ['livret'], DATES);

    expect(res).not.toBeNull();
    const live = res!.bands.find((b) => b.key === 'acc-live');
    expect(live).toMatchObject({ name: 'Livret A', institution: 'Banque du Toucan', accounts: 1 });
    const left = res!.bands.find((b) => b.key === 'acc-left');
    expect(left).toMatchObject({ name: 'PEL', institution: 'Banque du Martinet' });
  });

  it('ne donne pas de bande a un compte qui ne porte jamais rien', async () => {
    const res = await passbooks().compositionOf('alice', ['livret'], DATES);

    // The LEP has no balance on file at all, so its band would be five zeros: a legend
    // row the reader has to read before they can skip it.
    expect(res!.bands.map((b) => b.key)).not.toContain('acc-empty');
    expect(res!.bands.map((b) => b.key).sort()).toEqual(['acc-left', 'acc-live', 'acc-settled']);
  });

  it('laisse tomber a zero le compte solde avant d etre archive, sans le marquer', async () => {
    const res = await passbooks().compositionOf('alice', ['livret'], DATES);

    // Settled, then closed: the band is drawn while it held something and is simply
    // absent afterwards. Nothing to confess -- a zero is not a claim.
    expect(res!.byDate['2026-01-01']!['acc-settled']).toBe('3000.00');
    expect(res!.byDate['2026-03-01']!['acc-settled']).toBeUndefined();
    expect(res!.bands.find((b) => b.key === 'acc-settled')!.staleFrom).toBeNull();
  });

  it('dit a partir de quel jour la bande d un compte clos non solde est un souvenir', async () => {
    const res = await passbooks().compositionOf('alice', ['livret'], DATES);

    // The last figure typed on it is 1 500 on 15 February, and it was closed. Every day
    // after that the valuer holds that figure -- by design -- and no new one is coming, so
    // the band is 1 500 for ever. The first drawn day past the figure is 1 March.
    expect(res!.bands.find((b) => b.key === 'acc-left')!.staleFrom).toBe('2026-03-01');
    expect(res!.byDate['2026-05-01']!['acc-left']).toBe('1500.00');
  });

  it('ne marque pas le compte vivant dont la derniere figure est ancienne', async () => {
    const res = await passbooks().compositionOf('alice', ['livret'], DATES);

    // Its figure is three months old on the last drawn day and that is an ordinary thing:
    // the account is open and the next statement will move it. The mark is about a figure
    // nothing *can* update, not about an old one.
    expect(res!.bands.find((b) => b.key === 'acc-live')!.staleFrom).toBeNull();
  });

  it('fait de la somme des bandes la courbe de la categorie, jour par jour', async () => {
    const res = await passbooks().compositionOf('alice', ['livret'], DATES);

    // Computed here by hand off the six stated balances rather than from the service, so
    // this asserts the arithmetic and not its own output. The valuer holds the last figure
    // at or before the day -- a plateau and never an interpolation -- so: January is
    // 24 452 + 3 000 + 1 200, February is 24 979 + 3 000 + 1 200, and from March the
    // settled passbook is at zero while the closed one keeps its 1 500.
    const total = (date: string) =>
      Object.values(res!.byDate[date]!).reduce((acc, v) => acc + Number(v), 0);
    expect(total('2026-01-01')).toBeCloseTo(28652, 2);
    expect(total('2026-02-01')).toBeCloseTo(29179, 2);
    expect(total('2026-03-01')).toBeCloseTo(26479, 2);
    expect(total('2026-05-01')).toBeCloseTo(26479, 2);
  });

  it('rend chaque bande egale a la courbe du compte lui-meme', async () => {
    // The whole legitimacy of the drawing: a reader clicking from a band into that
    // account has to meet the band. Both come from `historyValuer`, and this is the
    // assertion that keeps them there rather than the intention that they should be.
    const svc = passbooks();
    const res = await svc.compositionOf('alice', ['livret'], DATES);

    let compared = 0;
    for (const band of res!.bands) {
      const own = await svc.forAccount('alice', band.key, 'all');
      for (const point of own.series) {
        // The account's own curve is drawn on its own days -- the days it has anything to
        // say about -- and the bands on the days the category's curve is drawn on. Where
        // the two grids meet, the figure has to be one figure.
        if (!DATES.includes(point.date)) continue;
        expect(res!.byDate[point.date]![band.key] ?? '0.00').toBe(point.value);
        compared++;
      }
    }
    // Named, so the day the two grids stop meeting this test fails instead of passing
    // vacuously on an empty loop. Four: the live passbook states a figure on both of the
    // first two drawn days, and the two closed ones only on the first -- their second
    // figure is dated mid-February, which is no day this curve is drawn on.
    expect(compared).toBe(4);
  });

  it('ne rend rien quand il n y a pas deux bandes a montrer', async () => {
    const db = new FakePrisma();
    db.seed('user', [{ id: 'alice', email: 'a@b.test', role: 'user' }]);
    db.seed('account', [account('acc-a', 'checking'), account('acc-b', 'checking')]);
    db.seed('manualBalance', [balance('b1', 'acc-a', '2026-01-01', '900')]);
    const svc = new AccountPerformanceService(db.client());

    // Two accounts on file, one of them carrying something: a single band the width of
    // the curve decomposes nothing, so no decomposition is offered. Same rule the wealth
    // stack applies one level up, one level down.
    expect(await svc.compositionOf('alice', ['courant'], DATES)).toBeNull();
    // And one point is a value, not a history.
    expect(await svc.compositionOf('alice', ['courant'], ['2026-01-01'])).toBeNull();
  });

  it('ne rend rien des comptes d un autre lecteur', async () => {
    const db = new FakePrisma();
    db.seed('user', [
      { id: 'alice', email: 'a@b.test', role: 'user' },
      { id: 'bob', email: 'b@b.test', role: 'user' },
    ]);
    db.seed('account', [
      { ...account('acc-bob-1', 'savings'), userId: 'bob' },
      { ...account('acc-bob-2', 'savings'), userId: 'bob' },
    ]);
    db.seed('manualBalance', [
      balance('b1', 'acc-bob-1', '2026-01-01', '900'),
      balance('b2', 'acc-bob-2', '2026-01-01', '800'),
    ]);

    expect(
      await new AccountPerformanceService(db.client()).compositionOf('alice', ['livret'], DATES),
    ).toBeNull();
  });
});

describe('Le repli au-dela de dix bandes', () => {
  /**
   * Thirteen passbooks: eleven small ones, one that is most of the category today, and
   * one that was most of it in January and has been empty ever since.
   */
  function crowd() {
    const db = new FakePrisma();
    db.seed('user', [{ id: 'alice', email: 'a@b.test', role: 'user' }]);
    const accounts = [];
    const balances = [];
    for (let i = 0; i < 11; i++) {
      accounts.push(account(`acc-small-${i}`, 'savings', { name: `Petit ${i}` }));
      // Ranked apart from each other, all of them far under the two below.
      balances.push(balance(`bs-${i}`, `acc-small-${i}`, '2026-01-01', String(100 + i)));
    }
    accounts.push(account('acc-big', 'savings', { name: 'Gros' }));
    balances.push(balance('bb', 'acc-big', '2026-01-01', '50000'));
    accounts.push(account('acc-past', 'savings', { name: 'Ancien' }));
    balances.push(balance('bp1', 'acc-past', '2026-01-01', '40000'));
    balances.push(balance('bp2', 'acc-past', '2026-02-01', '0'));
    db.seed('account', accounts);
    db.seed('manualBalance', balances);
    return new AccountPerformanceService(db.client());
  }

  it('replie le reste en une bande et n en dessine jamais plus de dix', async () => {
    const res = await crowd().compositionOf('alice', ['livret'], DATES);

    expect(res!.bands).toHaveLength(MAX_STACK_BANDS);
    const fold = res!.bands[MAX_STACK_BANDS - 1]!;
    // The fold has no one account to name, so it names none, and says how many it stands
    // for instead. Thirteen carrying bands, nine keep their name.
    expect(fold.key).toBe('autres');
    expect(fold.name).toBeNull();
    expect(fold.accounts).toBe(4);
  });

  it('garde sa bande au compte qui a compte, meme s il ne vaut plus rien aujourd hui', async () => {
    const res = await crowd().compositionOf('alice', ['livret'], DATES);

    // Ranked on the largest figure the band ever reaches over the drawn days, not on the
    // last one. `acc-past` was four fifths of the category in January and is empty now:
    // ranking on today would fold away the very band that explains the shape of the
    // curve, and the reader would be left with a mass called "others" and no name for it.
    expect(res!.bands.map((b) => b.key)).toContain('acc-past');
    expect(res!.byDate['2026-01-01']!['acc-past']).toBe('40000.00');
    expect(res!.byDate['2026-03-01']!['acc-past']).toBeUndefined();
  });

  it('somme dans la bande repliee exactement ce qu elle cache', async () => {
    const res = await crowd().compositionOf('alice', ['livret'], DATES);

    // Four folded accounts, the four smallest: 100, 101, 102 and 103.
    expect(res!.byDate['2026-01-01']!['autres']).toBe('406.00');
    // And what the fold hides it hides: it carries no mark of its own, because the mark
    // names one figure and a sum of several has none to point at.
    expect(res!.bands[MAX_STACK_BANDS - 1]!.staleFrom).toBeNull();
    expect(res!.bands[MAX_STACK_BANDS - 1]!.archived).toBe(false);
  });

  it('rend la meme liste et le meme repli a deux appels identiques', async () => {
    // Two accounts of equal weight must not swap bands between two renders, which on
    // screen is a band changing colour for no reason: the comparator ends on the id.
    const svc = crowd();
    const first = await svc.compositionOf('alice', ['livret'], DATES);
    const second = await svc.compositionOf('alice', ['livret'], DATES);

    expect(first!.bands.map((b) => b.key)).toEqual(second!.bands.map((b) => b.key));
  });
});
