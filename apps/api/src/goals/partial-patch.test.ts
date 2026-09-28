// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { ValidationPipe } from '@nestjs/common';
import type { PrismaService } from '../prisma/prisma.service';
import { FakePrisma } from '../common/fake-prisma';
import { GoalsService } from './goals.service';
import { PatchGoalDto } from './dto';

const USER = 'user-1';

/**
 * What a correction leaves alone, and what it takes back.
 *
 * The distinction lives in the body: a key that is not there means "leave it alone", a
 * key holding `null` means "clear it". Nothing in the service can tell the two apart on
 * its own, because the global `ValidationPipe` runs with `transform: true`: the body
 * goes through `plainToInstance`, and every field the class declares exists on the
 * instance whether the caller sent it or not. A test handing the service an object
 * literal would see keys only where the caller wrote one and prove nothing, so these
 * cases go through the pipe the way a request does.
 */
async function throughThePipe(payload: object): Promise<PatchGoalDto> {
  const pipe = new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true });
  return (await pipe.transform(payload, { type: 'body', metatype: PatchGoalDto })) as PatchGoalDto;
}

/** One reader and one goal stating everything a goal can state. */
async function world() {
  const db = new FakePrisma();
  db.seed('user', [{ id: USER, email: 'a@example.test', username: 'a', passwordHash: 'x' }]);
  const goals = new GoalsService(db.client() as PrismaService);
  const after = await goals.create(USER, {
    name: 'Voyage',
    icon: 'Plane',
    targetAmount: '1000.00',
    horizonMonths: 12,
    contributionAmount: '50.00',
    contributionFrequency: 'month',
  });
  return { goals, id: after.goals[0].id };
}

describe('a correction that only moves one field', () => {
  it('keeps the icon, the horizon and the effort the goal already stated', async () => {
    const { goals, id } = await world();

    const after = await goals.patch(USER, id, await throughThePipe({ name: 'Voyage au Japon' }));

    expect(after.goals[0]).toMatchObject({
      name: 'Voyage au Japon',
      icon: 'Plane',
      horizonMonths: 12,
      contributionAmount: '50.00',
      contributionFrequency: 'month',
    });
  });

  it('keeps them when the field that moves is the target', async () => {
    const { goals, id } = await world();

    const after = await goals.patch(USER, id, await throughThePipe({ targetAmount: '2000.00' }));

    expect(after.goals[0]).toMatchObject({
      targetAmount: '2000.00',
      icon: 'Plane',
      horizonMonths: 12,
      contributionAmount: '50.00',
      contributionFrequency: 'month',
    });
  });
});

describe('a correction that takes something back', () => {
  it('clears the field the body names with null, and only that one', async () => {
    const { goals, id } = await world();

    const after = await goals.patch(USER, id, await throughThePipe({ horizonMonths: null }));

    expect(after.goals[0]).toMatchObject({
      horizonMonths: null,
      icon: 'Plane',
      contributionAmount: '50.00',
      contributionFrequency: 'month',
    });
  });

  it('clears the icon the same way', async () => {
    const { goals, id } = await world();

    const after = await goals.patch(USER, id, await throughThePipe({ icon: null }));

    expect(after.goals[0]).toMatchObject({ icon: null, horizonMonths: 12 });
  });

  it('clears both halves of the effort at once', async () => {
    const { goals, id } = await world();

    const body = await throughThePipe({ contributionAmount: null, contributionFrequency: null });
    const after = await goals.patch(USER, id, body);

    expect(after.goals[0]).toMatchObject({
      contributionAmount: null,
      contributionFrequency: null,
      horizonMonths: 12,
      icon: 'Plane',
    });
  });
});
