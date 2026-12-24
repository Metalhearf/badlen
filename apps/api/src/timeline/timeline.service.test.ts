// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { emptyDatabase } from '../common/test-db';
import { TimelineService } from './timeline.service';

const USER = 'user-1';
const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
const account = (id: string, type: string, extra: Record<string, unknown> = {}) => ({
  id,
  userId: USER,
  name: id,
  type,
  institution: null,
  openedAt: null,
  archivedAt: null,
  realEstateKind: null,
  address: null,
  loanTermMonths: null,
  ...extra,
});

const operation = (id: string, date: Date, amount: string, label: string) => ({
  id,
  accountId: 'cc',
  date,
  amount,
  label,
  categoryId: null,
  searchText: label,
  dedupHash: id,
});

async function world(investorProfile: Record<string, unknown> | null, preferences: unknown = null) {
  const db = await emptyDatabase();
  await db.seed('User', [
    {
      id: USER,
      email: 'a@example.test',
      username: 'a',
      passwordHash: 'x',
      firstName: 'Bill',
      investorProfile,
      preferences,
    },
  ]);
  return { ...db, timeline: new TimelineService(db.db) };
}

describe('the timeline, derived from what the reader already stated', () => {
  it('dates a birth, a retirement at the chosen age and the full rate', async () => {
    const { timeline } = await world({ birthDate: '1988-06-15', retirementAge: 63 });
    const { birthDate, items } = await timeline.build(USER);
    expect(birthDate).toBe('1988-06-15');
    const byKey = Object.fromEntries(items.map((i) => [i.key, i]));
    expect(byKey['profile:birth']).toMatchObject({ date: '1988-06-15', note: 'Bill' });
    expect(byKey['profile:retirement']).toMatchObject({
      date: '2051-06-15',
      age: 63,
      approximate: true,
    });
    expect(byKey['profile:full_rate']).toMatchObject({ date: '2055-06-15', age: 67 });
  });

  it('proposes the legal age when none is chosen, and nothing for someone retired', async () => {
    const legal = (await (await world({ birthDate: '1990-01-10' })).timeline.build(USER)).items;
    expect(legal.find((i) => i.key === 'profile:retirement')?.age).toBe(64);
    const retired = (
      await (await world({ birthDate: '1950-01-10', pro: 'retraite' })).timeline.build(USER)
    ).items;
    expect(retired.map((i) => i.key)).toEqual(['profile:birth']);
  });

  it('turns accounts into openings, purchases, loans and tax thresholds', async () => {
    const { seed, timeline } = await world(null, { hiddenTimeline: ['account:cto:opened'] });
    await seed('Account', [
      account('pea', 'pea', { openedAt: day('2016-10-01') }),
      account('av', 'av', { openedAt: day('2019-10-01'), archivedAt: day('2020-01-01') }),
      account('house', 'real_estate', { openedAt: day('2015-10-01'), address: '12 rue des Lilas' }),
      account('loan', 'loan', { openedAt: day('2015-10-01'), loanTermMonths: 300 }),
      account('cto', 'cto', { openedAt: day('2018-10-01') }),
      account('livret', 'savings'),
    ]);
    const { items } = await timeline.build(USER);
    const byKey = Object.fromEntries(items.map((i) => [i.key, i]));
    expect(byKey['account:pea:tax']).toMatchObject({ type: 'tax.pea', date: '2021-10-01' });
    // Closed before its eight years: no threshold, but a closure.
    expect(byKey['account:av:tax']).toBeUndefined();
    expect(byKey['account:av:closed']?.category).toBe('account');
    expect(byKey['account:house:opened']).toMatchObject({
      type: 'housing.purchase',
      note: '12 rue des Lilas',
      source: 'property',
    });
    expect(byKey['account:loan:loan']).toMatchObject({
      type: 'credit.loan',
      end: '2040-10-01',
      ongoing: false,
    });
    expect(byKey['account:cto:opened']?.hidden).toBe(true);
    expect(items.some((i) => i.accountId === 'livret')).toBe(false);
    expect(items.map((i) => i.date)).toEqual([...items.map((i) => i.date)].sort());
  });

  it('dates a goal by its horizon, and leaves an undated one out', async () => {
    const { seed, timeline } = await world(null);
    await seed('Goal', [
      {
        id: 'bike',
        userId: USER,
        kind: 'project',
        name: 'Vélo',
        horizonMonths: 12,
        targetAmount: '800',
        createdAt: day('2026-04-12'),
      },
      {
        id: 'sofa',
        userId: USER,
        kind: 'project',
        name: 'Lave-linge',
        horizonMonths: null,
        targetAmount: '800',
        createdAt: day('2026-04-12'),
      },
      {
        id: 'c',
        userId: USER,
        kind: 'cushion',
        name: 'cushion',
        horizonMonths: null,
        targetAmount: '800',
        createdAt: day('2026-04-12'),
      },
    ]);
    const { items } = await timeline.build(USER);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ key: 'goal:bike', date: '2027-04-01', name: 'Vélo' });
  });

  it("reads nobody else's accounts", async () => {
    const { seed, timeline } = await world(null);
    await seed('User', [
      { id: 'user-2', email: 'b@example.test', username: 'b', passwordHash: 'x' },
    ]);
    await seed('Account', [
      { ...account('x', 'pea', { openedAt: day('2016-10-01') }), userId: 'user-2' },
    ]);
    expect((await timeline.build(USER)).items).toEqual([]);
  });
});

describe('an event the reader states', () => {
  const state = async (body: Record<string, unknown>) =>
    (await world(null)).timeline.createEvent(USER, {
      type: 'work.job',
      startsOn: '2010-09-01',
      ...body,
    } as never);

  it('lands on the timeline, running while it has no end', async () => {
    const { items } = await state({ note: 'CDI', precision: 'month' });
    expect(items[0]).toMatchObject({
      key: expect.stringMatching(/^event:/),
      type: 'work.job',
      date: '2010-09-01',
      precision: 'month',
      ongoing: true,
      source: 'stated',
    });
  });

  it('refuses an end before its start, an end on a moment, and a day the calendar lacks', async () => {
    await expect(state({ endsOn: '2009-01-01' })).rejects.toThrow(/précéder|before/);
    await expect(state({ type: 'family.marriage', endsOn: '2020-01-01' })).rejects.toThrow(
      /moment/,
    );
    await expect(state({ startsOn: '2021-02-29' })).rejects.toThrow();
    await expect(state({ startsOn: '1850-01-01' })).rejects.toThrow();
  });

  it('replaces the retirement the profile gives with the one the reader dated', async () => {
    const { timeline } = await world({ birthDate: '1988-06-15' });
    const { items } = await timeline.createEvent(USER, {
      type: 'work.retirement',
      startsOn: '2050-01-01',
    } as never);
    expect(items.filter((i) => i.type === 'work.retirement').map((i) => i.source)).toEqual([
      'stated',
    ]);
  });
});

describe('what a stated event or a property dates further on', () => {
  it("counts a child's majority, a donation's renewal, and a rental's two gain thresholds", async () => {
    const { seed, timeline } = await world(null);
    await seed('Account', [
      account('studio', 'real_estate', { openedAt: day('2021-10-01'), realEstateKind: 'locatif' }),
      account('home', 'real_estate', {
        openedAt: day('2015-10-01'),
        realEstateKind: 'residence_principale',
      }),
    ]);
    await timeline.createEvent(USER, {
      type: 'family.child_birth',
      startsOn: '2017-03-08',
      note: 'Léa',
    } as never);
    const { items } = await timeline.createEvent(USER, {
      type: 'family.donation',
      startsOn: '2020-05-01',
    } as never);
    const dated = (type: string) => items.filter((i) => i.type === type).map((i) => i.date);
    expect(dated('family.majority')).toEqual(['2035-03-08']);
    expect(items.find((i) => i.type === 'family.majority')).toMatchObject({
      note: 'Léa',
      source: 'event',
    });
    expect(dated('family.donation_renewal')).toEqual(['2035-05-01']);
    // The home owes nothing on its gain: only the rental counts down.
    expect(dated('tax.property_gain_income')).toEqual(['2043-10-01']);
    expect(dated('tax.property_gain_social')).toEqual(['2051-10-01']);
  });
});

describe('the large one-off expenses offered as events', () => {
  it('offers a big expense once, never a habit or a small one, and stays out of the way of a stated event', async () => {
    const { seed, timeline } = await world(null);
    await seed('Account', [account('cc', 'checking')]);
    const tx = (id: string, date: string, amount: string, label: string) =>
      operation(id, day(date), amount, label);
    await seed('Transaction', [
      tx('car', '2023-05-12', '-9500.00', 'Garage Martin'),
      tx('tax1', '2025-06-15', '-1147.00', 'Taxe foncière'),
      tx('tax2', '2026-06-15', '-1183.00', 'Taxe foncière'),
      tx('small', '2026-04-08', '-912.40', 'Voyage'),
    ]);
    const before = await timeline.build(USER);
    expect(before.suggestions).toEqual([
      {
        transactionId: 'car',
        date: '2023-05-12',
        label: 'Garage Martin',
        amount: '-9500',
        accountId: 'cc',
      },
    ]);
    const after = await timeline.createEvent(USER, {
      type: 'purchase.car',
      startsOn: '2023-05-01',
    } as never);
    expect(after.suggestions).toEqual([]);
    // Nothing left above the first floor: the trip comes under the next one down.
    expect(after.nextSuggestions).toEqual({ skip: 0, floor: 500 });
    const lower = await timeline.suggestionPage(USER, { skip: 0, floor: 500 });
    expect(lower.suggestions.map((s) => s.transactionId)).toEqual(['small']);
    expect(lower.nextSuggestions).toBeNull();
  });

  it('offers three, and one called not notable gives its place to the next', async () => {
    const big = ['car', 'roof', 'piano', 'boat', 'kitchen'];
    const { seed, timeline } = await world(null, { dismissedSuggestions: ['roof', 'gone'] });
    await seed('Account', [account('cc', 'checking')]);
    await seed(
      'Transaction',
      big.map((id, i) => operation(id, day(`202${i}-03-10`), `-${9000 - i * 1000}.00`, id)),
    );
    const { suggestions, dismissedSuggestions } = await timeline.build(USER);
    expect(suggestions.map((s) => s.transactionId)).toEqual(['car', 'piano', 'boat']);
    // An id that names no candidate any more is not counted as one set aside.
    expect(dismissedSuggestions).toEqual(['roof']);
  });

  it('pages through the rest without repeating one, then goes down a floor', async () => {
    const amounts = { car: 9000, piano: 7000, boat: 6000, kitchen: 5000, sofa: 800, bike: 600 };
    const { seed, timeline } = await world(null, { dismissedSuggestions: ['roof', 'sofa'] });
    await seed('Account', [account('cc', 'checking')]);
    await seed(
      'Transaction',
      Object.entries({ ...amounts, roof: 8000 }).map(([id, eur], i) =>
        operation(id, day(`20${10 + i}-03-10`), `-${eur}.00`, id),
      ),
    );
    const first = await timeline.build(USER);
    expect(first.suggestions.map((s) => s.transactionId)).toEqual(['car', 'piano', 'boat']);
    // A dismissal under the first floor is still reported, or a write from here would undo it.
    expect(first.dismissedSuggestions).toEqual(['sofa', 'roof']);
    expect(first.nextSuggestions).toEqual({ skip: 3, floor: 1500 });
    const second = await timeline.suggestionPage(USER, first.nextSuggestions!);
    expect(second.suggestions.map((s) => s.transactionId)).toEqual(['kitchen']);
    expect(second.nextSuggestions).toEqual({ skip: 4, floor: 500 });
    const third = await timeline.suggestionPage(USER, second.nextSuggestions!);
    expect(third.suggestions.map((s) => s.transactionId)).toEqual(['bike']);
    expect(third.nextSuggestions).toBeNull();
  });

  it('stays linear in the rows, however many ids were set aside and events stated', async () => {
    const ids = Array.from({ length: 40_000 }, (_, i) => `gone${i}`);
    const { seed, sql, timeline } = await world(null, { dismissedSuggestions: ids });
    await seed('Account', [account('cc', 'checking')]);
    // One statement a table: a row at a time, the seeding would take longer than the call.
    await sql(
      `INSERT INTO "Transaction" ("id", "accountId", "date", "amount", "label", "searchText", "dedupHash")
       SELECT 't' || i, 'cc', TIMESTAMP '1990-01-01' + i * INTERVAL '1 day', -(2000 + i),
              'achat ' || i, 'achat ' || i, 't' || i
       FROM generate_series(0, 19999) AS i`,
    );
    // Every other year stated, so the scan meets both near and far rows.
    await sql(
      `INSERT INTO "LifeEvent" ("id", "userId", "type", "startsOn", "updatedAt")
       SELECT 'e' || i, $1, 'purchase.car', make_timestamp(1990 + 2 * (i % 30), 1, 1, 0, 0, 0), now()
       FROM generate_series(0, 19999) AS i`,
      [USER],
    );
    const started = performance.now();
    const page = await timeline.suggestionPage(USER, { skip: 0, floor: 1500 });
    expect(performance.now() - started).toBeLessThan(5000);
    expect(page.suggestions).toHaveLength(3);
  });
});
