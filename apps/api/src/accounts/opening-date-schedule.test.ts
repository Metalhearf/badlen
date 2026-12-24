import { describe, expect, it, vi } from 'vitest';
import { BadRequestException, ValidationPipe } from '@nestjs/common';
import type { ValidationError } from 'class-validator';
import { emptyDatabase, type TestDatabase } from '../common/test-db';
import { AccountsController } from './accounts.controller';
import { AccountsService } from './accounts.service';
import { CreateAccountDto, PatchAccountDto } from './dto';
import { RealEstateService } from '../real-estate/real-estate.service';
import { utcToday, ymd } from '../common/date-utc';

/**
 * What this column can hold, and what a change to it costs. Nothing about a loan's debt.
 *
 * This file spent thirteen rounds trying to hold one invariant from the WRITING side: a
 * financed property must never be valued as if its debt were repaid. Every door closed
 * revealed another: the day, the principal, the term, archiving the loan, archiving the
 * property and reactivating it, stating a balance, because the invariant belongs to the
 * RELATION between two accounts and no check on a single row's mutation can hold it. It
 * is held on the READING side now, and the proof lives beside the rule:
 * `real-estate/who-answers-the-debt.test.ts`.
 *
 * So nothing here refuses a change for the sake of a figure any more. What is left is what
 * belongs to this column and only to it: a day that exists, a day that is not ahead of the
 * reader's own calendar where this kind of date has no tomorrow, and the day travelling
 * with the creation rather than in a PATCH behind it.
 */

const USER = 'user-1';
const me = { id: USER } as never;
const unreachable = null as never;

/** A flat worth 300 000, and the mortgage that funds it: 200 000 at 2.4% over 240 months. */
async function world() {
  const db = await emptyDatabase();
  await db.seed('User', [{ id: USER, email: 'a@example.test', username: 'a', passwordHash: 'x' }]);
  await db.seed('Account', [
    {
      id: 'acc-flat',
      userId: USER,
      name: 'Appartement',
      type: 'real_estate',
      currency: 'EUR',
      realEstateKind: 'appartement',
      openedAt: new Date('2015-01-15T00:00:00.000Z'),
      linkedAccountId: null,
      archivedAt: null,
    },
    {
      id: 'acc-loan',
      userId: USER,
      name: 'Prêt immobilier',
      type: 'loan',
      currency: 'EUR',
      openedAt: new Date('2015-01-15T00:00:00.000Z'),
      loanOriginalPrincipal: '200000',
      loanRatePct: '2.4',
      loanTermMonths: 240,
      linkedAccountId: 'acc-flat',
      archivedAt: null,
    },
    {
      id: 'acc-bare',
      userId: USER,
      name: 'Prêt étudiant',
      type: 'loan',
      currency: 'EUR',
      openedAt: new Date('2020-09-01T00:00:00.000Z'),
      loanOriginalPrincipal: null,
      loanRatePct: null,
      loanTermMonths: null,
      linkedAccountId: null,
      archivedAt: null,
    },
  ]);
  await db.seed('ManualBalance', [
    { id: 'b1', accountId: 'acc-flat', balance: '300000', date: new Date('2026-06-30') },
    { id: 'b2', accountId: 'acc-loan', balance: '142350.5', date: new Date('2026-06-30') },
    { id: 'b3', accountId: 'acc-bare', balance: '8000', date: new Date('2026-06-30') },
  ]);
  return db;
}

function controller(db: TestDatabase) {
  const service = new AccountsService(
    db.db,
    unreachable,
    unreachable,
    unreachable,
    unreachable,
    unreachable,
    unreachable,
    unreachable,
  );
  const snapshots = { runForUser: vi.fn(), backfillForUser: vi.fn(), rewriteFrom: vi.fn() };
  return new AccountsController(service, unreachable, unreachable, snapshots as never);
}

/** What /immobilier would draw for the flat, computed by the service that draws it. */
async function property(db: TestDatabase) {
  const res = await new RealEstateService(db.db).computeForUser(USER);
  return { flat: res.properties.find((p) => p.accountId === 'acc-flat')!, totals: res.totals };
}

const openedAt = async (db: TestDatabase, id: string) =>
  (await db.db.orm.public.Account.where({ id }).select('openedAt').first())!.openedAt;

const accountIds = async (db: TestDatabase) =>
  (
    await db.db.orm.public.Account.select('id')
      .orderBy((a) => a.id.asc())
      .all()
  ).map((a) => a.id);

/**
 * The body as the route leaves it, validation included.
 *
 * The pipe is the same one `main.ts` installs, and it is here rather than skipped because
 * a test calling the controller directly can prove an exit the route refuses: `@Min(1)`
 * on `loanTermMonths` answers 400 long before the service is reached. What the reader can
 * actually do is what this file is for.
 */
async function through(payload: object, metatype: object = PatchAccountDto) {
  let refused: string[] = [];
  const pipe = new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
    exceptionFactory: (errors: ValidationError[]) => {
      refused = errors.map((e) => e.property).sort();
      return new BadRequestException(refused);
    },
  });
  const body = (await pipe
    .transform(payload, { type: 'body', metatype: metatype as never })
    .catch(() => payload)) as PatchAccountDto & CreateAccountDto;
  return { refused, body };
}

describe("a loan's start day", () => {
  /**
   * Clearing it is allowed on a mortgage like anywhere else, and the property keeps its
   * figures. What a loan owes is the balance its reader stated, schedule or no schedule,
   * so the write needs no refusal: what matters is that the clearing goes through AND the
   * property's figures do not move by a cent.
   */
  it('is cleared without skewing anything on the property it funds', async () => {
    const db = await world();
    const before = await property(db);
    // The starting point: the debt really is counted in what the page shows.
    expect(before.flat.loan).not.toBeNull();
    expect(before.flat.equity).toBeLessThan(before.flat.value);
    expect(before.totals.debt).toBeGreaterThan(0);

    await controller(db).patch(me, 'acc-loan', { openedAt: '' });
    expect(await openedAt(db, 'acc-loan')).toBeNull();

    const after = await property(db);
    // The schedule is gone, the debt is not: that is the whole difference.
    expect(after.flat.loan!.schedule).toBeNull();
    expect(after.flat.loan!.remainingBalance).toBe(142350.5);
    expect(after.flat.equity).toBe(before.flat.equity);
    expect(after.flat.ltv).toBe(before.flat.ltv);
    expect(after.totals.debt).toBe(before.totals.debt);
  });

  it('is cleared on a loan carrying no schedule too', async () => {
    const db = await world();
    await controller(db).patch(me, 'acc-bare', { openedAt: '' });
    expect(await openedAt(db, 'acc-bare')).toBeNull();
  });

  /* The principal is the next door onto the same state, and it goes through for the same
     reason. `who-answers-the-debt.test.ts` holds the three of them one by one. */
  it('lets the principal be cleared too, without moving the debt', async () => {
    const db = await world();
    const before = await property(db);
    const { refused, body } = await through({ loanOriginalPrincipal: '0' });
    expect(refused).toEqual([]);

    await controller(db).patch(me, 'acc-loan', body);

    const after = await property(db);
    expect(after.flat.equity).toBe(before.flat.equity);
    expect(after.flat.ltv).toBe(before.flat.ltv);
    expect(after.totals.debt).toBe(before.totals.debt);
  });

  /* The term keeps a bound of its own, which has nothing to do with the debt: a loan of
     zero months does not exist, and the route refuses it before the service. */
  it('refuses a term of zero months, which is no term', async () => {
    const { refused } = await through({ loanTermMonths: 0 });
    expect(refused).toEqual(['loanTermMonths']);
  });

  it('lets a loan leaving the property be cleared in the same save', async () => {
    const db = await world();
    const { refused, body } = await through({ openedAt: '', linkedAccountId: '' });
    expect(refused).toEqual([]);
    await controller(db).patch(me, 'acc-loan', body);
    expect(await openedAt(db, 'acc-loan')).toBeNull();
  });

  /**
   * The future, refused where this date has none and accepted where it has one.
   *
   * A loan signed today whose first instalment falls next month is the ordinary case, and
   * the amortization already computes it correctly. An envelope, an object and a share of
   * paper real estate have no tomorrow. The route applies the same table as the card, or
   * the two doors contradict each other.
   */
  it('accepts a first instalment to come and refuses a purchase to come', async () => {
    const db = await world();
    const ahead = new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10);

    await controller(db).patch(me, 'acc-bare', { openedAt: ahead });
    expect(await openedAt(db, 'acc-bare')).toEqual(new Date(`${ahead}T00:00:00.000Z`));

    await db.seed('Account', [
      {
        id: 'acc-watch',
        userId: USER,
        name: 'Montre',
        type: 'object',
        currency: 'EUR',
        openedAt: new Date('2021-04-12T00:00:00.000Z'),
        linkedAccountId: null,
        archivedAt: null,
      },
    ]);
    await expect(controller(db).patch(me, 'acc-watch', { openedAt: ahead })).rejects.toThrow();
    expect(await openedAt(db, 'acc-watch')).toEqual(new Date('2021-04-12T00:00:00.000Z'));
  });

  /* The day the route serves is the day the reader typed. The amortization snaps to the
     first of the month to walk its schedule, but that is an implementation detail:
     publishing it would put the first back into a field where the reader typed the
     fifteenth, and the next save would write it to the column without a word. */
  it('serves the day as it was entered, without snapping it to the first of the month', async () => {
    const { loan } = (await property(await world())).flat;
    expect(loan!.startDate).toBe('2015-01-15');
    // The schedule itself does start on the first of the month.
    expect(loan!.schedule!.points[0]!.date).toBe('2015-01-01');
    expect(loan!.schedule!.payoffDate).toBe('2035-01-01');
  });
});

/** A day the reader's own calendar is on, or past, whatever their offset from Greenwich. */
const utcDayPlus = (days: number) => ymd(new Date(utcToday().getTime() + days * 86_400_000));

/**
 * The future is a statement about the READER's calendar, not the server's.
 *
 * Just after midnight in Paris it is still the previous day at Greenwich: the card reads
 * the local calendar and the route reads the UTC day, so the route refused a day the card
 * offered, on that very day. Offsets run from UTC-12 to UTC+14, so a reader's day is at
 * most one day ahead of the UTC day: the route accepts up to utcToday + 1 and can no
 * longer refuse a day somebody is living through.
 */
describe('today, on the other side of Greenwich', () => {
  const envelope = (db: TestDatabase) =>
    db.seed('Account', [
      {
        id: 'acc-av',
        userId: USER,
        name: 'Sérénix Horizon 2',
        type: 'av',
        currency: 'EUR',
        openedAt: null,
        linkedAccountId: null,
        archivedAt: null,
      },
    ]);

  it('accepts the day the reader calls today, a night ahead of Greenwich', async () => {
    const db = await world();
    await envelope(db);
    const theirToday = utcDayPlus(1);

    await controller(db).patch(me, 'acc-av', { openedAt: theirToday });
    expect(await openedAt(db, 'acc-av')).toEqual(new Date(`${theirToday}T00:00:00.000Z`));
  });

  /* The refusal stays a refusal: two days ahead, no calendar on the planet is there. */
  it('still refuses a day nobody is living yet', async () => {
    const db = await world();
    await envelope(db);
    await expect(controller(db).patch(me, 'acc-av', { openedAt: utcDayPlus(2) })).rejects.toThrow();
    expect(await openedAt(db, 'acc-av')).toBeNull();
  });
});

/**
 * The date travels WITH the creation, and not in a second request.
 *
 * On the screen that adds an object, a reader mistypes the year. Created first and
 * refused afterwards, the account stays in the database with no details, no balance and
 * no date, the form is empty, and a second attempt leaves a second one. What is checked
 * here is the CONDITION and not the message: after the refusal the account list is
 * exactly the one from before.
 */
describe('the date that travels with the creation', () => {
  it('leaves no account behind when the day is refused', async () => {
    const db = await world();
    const listBefore = await accountIds(db);
    const { refused, body } = await through(
      { name: "Louis d'or 20F", type: 'object', openedAt: utcDayPlus(220) },
      CreateAccountDto,
    );
    expect(refused).toEqual([]);

    await expect(controller(db).create(me, body)).rejects.toThrow();

    expect(await accountIds(db)).toEqual(listBefore);
  });

  it('writes the stated day without a second request', async () => {
    const db = await world();
    const { refused, body } = await through(
      { name: 'Montre', type: 'object', openedAt: '2021-04-12' },
      CreateAccountDto,
    );
    expect(refused).toEqual([]);

    const created = (await controller(db).create(me, body)) as { id: string };
    expect(await openedAt(db, created.id)).toEqual(new Date('2021-04-12T00:00:00.000Z'));
  });
});

/**
 * A day the calendar does not have, refused where the future already is.
 *
 * A 29 February of a year that is not a leap year passes a shape check, because
 * `new Date('2026-02-29')` is not an invalid date: it rolls forward to 1 March. Written
 * through, the whole schedule starts a month after the day that was typed, without a
 * word. The rule lives in the same place as the future rule now, on both doors.
 */
describe('a day that does not exist', () => {
  it('is refused on creation, and nothing is created', async () => {
    const db = await world();
    const listBefore = await accountIds(db);
    const { refused, body } = await through(
      { name: 'Prêt immobilier', type: 'loan', openedAt: '2026-02-29' },
      CreateAccountDto,
    );
    expect(refused).toEqual([]);

    await expect(controller(db).create(me, body)).rejects.toThrow(/calendrier/);

    expect(await accountIds(db)).toEqual(listBefore);
  });

  it('is refused on correction, and the column keeps the stated day', async () => {
    const db = await world();
    await expect(controller(db).patch(me, 'acc-bare', { openedAt: '2026-02-29' })).rejects.toThrow(
      /calendrier/,
    );
    expect(await openedAt(db, 'acc-bare')).toEqual(new Date('2020-09-01T00:00:00.000Z'));

    // The 29 February of a leap year does exist, and is written as it was typed.
    await controller(db).patch(me, 'acc-bare', { openedAt: '2024-02-29' });
    expect(await openedAt(db, 'acc-bare')).toEqual(new Date('2024-02-29T00:00:00.000Z'));
  });
});
