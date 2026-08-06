import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { collectRoutes } from './controller-routes';

/**
 * Everything a reader can create, and for each one what can be corrected, what can be
 * deleted, and what cannot.
 *
 * The maintainer puts it this way: a line already added must be repairable. This file is
 * that sentence held against the schema. Every model schema.prisma declares appears
 * below with the route that creates it, the route that corrects it and the route that
 * deletes it, or with the reason there is none. A model added tomorrow makes this test
 * red until somebody answers the three questions for it, which is the only mechanism
 * that keeps the next hand-entered field from becoming permanent by omission.
 *
 * The routes named here are checked against the controller sources, so renaming one and
 * forgetting this inventory is red too, and a verb declared on a route that does not
 * exist cannot sit here looking like a promise.
 */

/** Why a row carries no correction route, or no deletion route. */
type Reason = string;

interface Surface {
  /** How a reader brings the row into being, or why no route does. */
  create: string | { none: Reason };
  /** The route that repairs it, or why none exists. */
  edit: string | { none: Reason };
  /** The route that deletes it, or why none exists. */
  remove: string | { none: Reason };
}

const SYSTEM_WRITES =
  'Written by the application, never typed: there is nothing a reader could have got ' +
  'wrong in it, and correcting it by hand would only make it disagree with what it ' +
  'summarises.';
const UNUSED_STAGING =
  'A staging area for a batch import that no code path writes to today: the import that ' +
  'exists (POST /v1/import) commits its operations straight away. Nothing a reader can ' +
  'create, so nothing to repair, and the import is out of scope by explicit instruction.';
const RESTORED_ONLY =
  'A dated buy/sell lot. No route creates one: they arrive with a restored backup, and ' +
  'the demo account is seeded with them. Reading them is what draws the lot history of a ' +
  'line, and the import that would produce them is out of scope by explicit instruction.';

const INVENTORY: Record<string, Surface> = {
  User: {
    create: 'POST /auth/register',
    edit: 'PATCH /auth/me',
    remove: 'DELETE /auth/me',
  },
  CourseProgress: {
    create: 'PUT /course/progress',
    edit: 'PUT /course/progress',
    remove: 'DELETE /course/progress',
  },
  UserAchievement: {
    create: 'POST /achievements/signal',
    // Marking one as seen is the only thing a reader changes about an unlocked
    // achievement; the date it was unlocked on is a fact, not a field.
    edit: 'POST /achievements/seen',
    remove: 'DELETE /achievements',
  },
  // Two rows behind one model, so the inventory names both ways in and both ways out.
  // The cushion is written by a single upsert because a reader has exactly one of it,
  // and it is the same gesture whether it exists yet or not; a project is created,
  // patched and deleted by id like any other line.
  Goal: {
    create: 'POST /goals (un projet), PUT /goals/cushion (le matelas)',
    edit: 'PATCH /goals/:id (un projet), PUT /goals/cushion (le matelas)',
    remove: 'DELETE /goals/:id (un projet), DELETE /goals/cushion (le matelas)',
  },
  ApiKey: {
    create: 'POST /api-keys',
    edit: {
      none:
        'A key is shown once and stored as a hash. There is no field of it a reader ' +
        'could repair: a wrong name is cheaper to revoke and reissue than a route that ' +
        'would suggest the secret itself can be changed.',
    },
    remove: 'DELETE /api-keys/:id',
  },
  RefreshToken: {
    create: 'POST /auth/login',
    edit: {
      none: 'A session is a fact about a browser, not a line somebody typed.',
    },
    remove: 'DELETE /auth/sessions/:id',
  },
  Account: {
    create: 'POST /accounts',
    edit: 'PATCH /accounts/:id',
    remove: 'DELETE /accounts/:id',
  },
  Asset: {
    // Created as a side effect of adding a line, from the ISIN or the ticker.
    create: 'POST /accounts/:id/holdings',
    // Its TER is the one field a reader enters, and it travels on the line's route.
    edit: 'PATCH /accounts/:id/holdings/:holdingId',
    remove: {
      none:
        'A security is shared by every line that holds it and carries the price ' +
        'history, so deleting one from under a line is refused by the schema itself ' +
        '(onDelete: Restrict). An asset no line holds any more stays, invisible, and ' +
        'keeps its prices for the day the line comes back.',
    },
  },
  Trade: {
    create: 'POST /data/import (restored from a backup)',
    edit: { none: RESTORED_ONLY },
    remove: { none: RESTORED_ONLY },
  },
  Holding: {
    create: 'POST /accounts/:id/holdings',
    edit: 'PATCH /accounts/:id/holdings/:holdingId',
    remove: 'DELETE /accounts/:id/holdings/:holdingId',
  },
  ManualBalance: {
    create: 'POST /accounts/:id/balance',
    edit: 'PATCH /accounts/:id/balance/:balanceId',
    remove: 'DELETE /accounts/:id/balance/:balanceId',
  },
  DeletedTransaction: {
    create: 'DELETE /transactions/:id',
    edit: {
      none:
        'The gravestone of a deleted operation, and the only thing that keeps the next ' +
        'import from writing it straight back. A reader who wants it back re-enters the ' +
        'operation, which is what makes the tombstone stop matching.',
    },
    remove: {
      none: 'Follows the gravestone above: removing it would resurrect the deleted line.',
    },
  },
  Transaction: {
    create: 'POST /transactions',
    edit: 'PATCH /transactions/:id',
    remove: 'DELETE /transactions/:id',
  },
  Category: {
    create: 'POST /categories',
    edit: 'PATCH /categories/:id',
    remove: 'DELETE /categories/:id',
  },
  CategoryRule: {
    create: 'POST /categories/rules',
    edit: {
      none:
        'A rule is three fields and nothing hangs off it: deleting one destroys no ' +
        'history and re-adding it is the same single form. Auto-categorisation is ' +
        're-run on demand, so a corrected rule catches up with one click either way.',
    },
    remove: 'DELETE /categories/rules/:id',
  },
  PriceHistory: {
    create: 'POST /accounts/:id/sync',
    edit: { none: SYSTEM_WRITES },
    remove: { none: SYSTEM_WRITES },
  },
  NetWorthSnapshot: {
    create: 'POST /snapshots/run',
    edit: { none: SYSTEM_WRITES },
    remove: {
      none:
        'A point of the net-worth curve, recomputed from the accounts it summarises. ' +
        'POST /snapshots/run overwrites the day it runs on, which is the correction.',
    },
  },
  Credential: {
    create: 'PUT /credentials/:provider',
    edit: 'PUT /credentials/:provider',
    remove: 'DELETE /credentials/:provider',
  },
  ImportBatch: {
    create: { none: UNUSED_STAGING },
    edit: { none: UNUSED_STAGING },
    remove: { none: UNUSED_STAGING },
  },
  StagedTransaction: {
    create: { none: UNUSED_STAGING },
    edit: { none: UNUSED_STAGING },
    remove: { none: UNUSED_STAGING },
  },
  MappingProfile: {
    create: { none: UNUSED_STAGING },
    edit: { none: UNUSED_STAGING },
    remove: { none: UNUSED_STAGING },
  },
  AppSetting: {
    create: 'PUT /admin/settings',
    edit: 'PUT /admin/settings',
    remove: {
      none:
        'A setting of the instance, not a line: it is overwritten, and its absence and ' +
        'its default value mean the same thing.',
    },
  },
};

/** The models schema.prisma declares, which is what the inventory has to cover. */
function schemaModels(): string[] {
  const schema = readFileSync(join(__dirname, '../../prisma/schema.prisma'), 'utf8');
  return [...schema.matchAll(/^model (\w+) \{/gm)].map((m) => m[1]!);
}

/**
 * The routes a cell names, each minus the parenthetical that says which line it serves.
 *
 * A cell holds more than one when a model carries two kinds of row with two ways in:
 * `Goal` is the safety cushion and the projects at once, and writing "PUT /goals/cushion"
 * alone would leave the project routes unchecked while looking complete.
 */
function routesOf(value: string): string[] {
  return value.split(/,\s*(?=[A-Z]+ \/)/).map((part) => part.replace(/\s*\(.*\)$/, '').trim());
}

describe('ce qu un lecteur cree, et ce qui peut etre repare', () => {
  const models = schemaModels();

  it('couvre exactement les modeles que le schema declare', () => {
    expect([...models].sort()).toEqual(Object.keys(INVENTORY).sort());
  });

  it('ne nomme que des routes que les controleurs portent vraiment', () => {
    const declared = collectRoutes();
    const named = new Set<string>();
    for (const surface of Object.values(INVENTORY)) {
      for (const value of [surface.create, surface.edit, surface.remove]) {
        if (typeof value === 'string') for (const route of routesOf(value)) named.add(route);
      }
    }
    expect([...named].filter((r) => !declared.includes(r))).toEqual([]);
  });

  it('donne une raison ecrite partout ou un verbe manque', () => {
    for (const [model, surface] of Object.entries(INVENTORY)) {
      for (const [verb, value] of Object.entries({
        create: surface.create,
        edit: surface.edit,
        remove: surface.remove,
      })) {
        if (typeof value === 'string') continue;
        expect(value.none.length, `${model}.${verb}`).toBeGreaterThan(60);
      }
    }
  });

  /**
   * The three lines a reader types most often and gets wrong most often. They are
   * asserted by name rather than by count: this is the promise of the point, and a
   * refactor that dropped one of these routes would otherwise only make the inventory
   * disagree with itself, quietly, in the direction of "no correction available".
   */
  it('les trois lignes saisies a la main se corrigent et se suppriment', () => {
    for (const model of ['Holding', 'ManualBalance', 'Transaction'] as const) {
      expect(typeof INVENTORY[model]!.edit, `${model}.edit`).toBe('string');
      expect(typeof INVENTORY[model]!.remove, `${model}.remove`).toBe('string');
    }
  });
});
