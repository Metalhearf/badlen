// @vitest-environment node
// Nothing here renders and nothing here talks to a database: it reads schema.prisma and
// one source file. A jsdom would cost about a second and a half and buy this file nothing.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * What `DELETE /data/financial` takes away, model by model, held against the schema.
 *
 * Like backup-coverage.test.ts, the point of this file is the failure it produces. A
 * model added to schema.prisma makes it red until somebody writes down which side of the
 * line it falls on, with the reason. Nothing else can: an erasure that quietly leaves a
 * table behind looks exactly like one that took it, from the outside and from the answer
 * it returns, and the table it left is a table of somebody's money.
 *
 * The two lists are not symmetric in what they cost to get wrong. A model wrongly in
 * `KEPT` leaves financial data behind after a reader asked for it to be gone, which is
 * the defect this whole feature exists to prevent; `Credential` is the sharpest case,
 * being encrypted exchange keys. A model wrongly in `WIPED` destroys something a reader
 * did not ask to lose, and `User`, `ApiKey` and `RefreshToken` are why the erasure is a
 * different route from deleting the account at all.
 *
 * `AppSetting` is on neither list and has its own line below: it belongs to whoever runs
 * the server, not to a reader, so it is not this route's business either way.
 */

/** A model the erasure empties, and how its rows are reached from the reader. */
const WIPED: Record<string, string> = {
  Account:
    'Deleted by userId. Its holdings, balances, operations, tombstones and lots follow by cascade.',
  Asset:
    'Deleted by userId, after the accounts, since Holding.asset is onDelete: Restrict and a ' +
    'security still held refuses to go.',
  Holding: 'Cascades from its account, which goes by userId.',
  ManualBalance: 'Cascades from its account, which goes by userId.',
  Transaction: 'Cascades from its account, which goes by userId.',
  DeletedTransaction:
    'Cascades from its account, and it has to: this is the tombstone table of import ' +
    'deduplication, so leaving it leaves a register of the operations the reader used to ' +
    'hold, which is the opposite of an erasure.',
  Trade: 'Cascades from its account, and never from its asset, which it only points at.',
  PriceHistory:
    'Cascades from its asset. This is the row count that hurts, and the confirmation says ' +
    'so: years of daily quotes have to be downloaded from the providers again.',
  Category:
    'Deleted by userId. Its rules cascade and its children lose their parent on the way out.',
  CategoryRule: 'Deleted by userId, and cascades from its category as well.',
  NetWorthSnapshot:
    'Deleted by userId. The daily net-worth curve summarises accounts that are going, so ' +
    'leaving the points would leave a graph of a portfolio that no longer exists.',
  ImportBatch: 'Deleted by userId. Its staged rows follow by cascade.',
  StagedTransaction: 'Cascades from its batch, which goes by userId.',
  MappingProfile:
    'Deleted by userId. No screen has ever filled this table, so it is empty in practice; ' +
    'it is swept anyway, because "in practice" is not a rule a restore has to respect.',
  Credential:
    'Deleted by userId, and this is the line that matters most: encrypted provider keys and ' +
    'wallet secrets. An erasure that leaves an exchange key behind is not an erasure.',
  Goal:
    'Deleted by userId. A goal is a target in euros, a monthly expense and the accounts that ' +
    'fund it: leaving it would leave a statement of what the reader earns and spends, pointing ' +
    'at accounts that are going, which is exactly the shape of thing this route removes.',
};

/** A model the erasure leaves alone, and why leaving it is right. */
const KEPT: Record<string, string> = {
  User:
    'The row stays, and that is the whole difference between this and deleting the account: ' +
    'the email, the password, the second factor and the recovery codes. One column of it is ' +
    'cleared, investorProfile, which the test below pins on its own.',
  RefreshToken:
    'The open sessions. A reader erasing their figures is not asking to be signed out of the ' +
    'browser they are holding, and the password still works either way.',
  ApiKey:
    'Keys the reader created by hand, one at a time, and which are shown once and never again. ' +
    'Revoking them is a button of its own on another tab; taking them here would be a loss ' +
    'nobody asked for and nobody could undo.',
  CourseProgress:
    'Where the reader is in the course. Not a financial figure, and it has its own reset.',
  UserAchievement:
    'Achievements stay, deliberately, and this is the one that looks odd: a badge saying "you ' +
    'tracked ten accounts" over zero accounts. It follows a decision this project already made ' +
    'elsewhere, that an achievement once earned is never lost, which is what makes progression a ' +
    'story rather than a state. The reader who dislikes the mismatch has a reset button for them.',
};

/**
 * The one model that is neither: an instance setting belongs to whoever runs the server.
 * Named here rather than left out, so a reader of this file is not left wondering.
 */
const NEITHER: Record<string, string> = {
  AppSetting:
    'A setting of the instance and not of a reader: whether registration is open is not ' +
    'somebody money. No route scoped to a user has any business writing it.',
};

function schemaModels(): string[] {
  const schema = readFileSync(join(__dirname, '../../prisma/schema.prisma'), 'utf8');
  return [...schema.matchAll(/^model (\w+) \{/gm)].map((m) => m[1]!);
}

const wipeSource = () => readFileSync(join(__dirname, 'wipe.service.ts'), 'utf8');

describe('ce qu un effacement emporte, et ce qu il laisse', () => {
  it('classe exactement les modeles que le schema declare', () => {
    const declared = [...Object.keys(WIPED), ...Object.keys(KEPT), ...Object.keys(NEITHER)];
    expect(declared.sort()).toEqual(schemaModels().sort());
    // On exactly one of the three lists, never two.
    expect(declared).toHaveLength(new Set(declared).size);
  });

  it('donne une raison ecrite pour chaque modele, des deux cotes de la ligne', () => {
    for (const [model, reason] of [
      ...Object.entries(WIPED),
      ...Object.entries(KEPT),
      ...Object.entries(NEITHER),
    ]) {
      expect(reason.length, model).toBeGreaterThan(20);
    }
  });

  /**
   * The inventory above says what should happen; this reads the service and checks it
   * says the same thing. A model moved from KEPT to WIPED in the list and nowhere else
   * would otherwise be a comment claiming an erasure that never runs.
   *
   * Only the models the service names itself are checked: the ones marked as cascading
   * are carried by the schema, which is proved against a real database in
   * common/tenant-isolation.live.test.ts, since a referential action does not exist in
   * any double.
   */
  it('le service supprime bien chaque table qu il ne laisse pas a une cascade', () => {
    const source = wipeSource();
    const cascading = Object.entries(WIPED)
      .filter(([, reason]) => reason.startsWith('Cascades from'))
      .map(([model]) => model);
    const byHand = Object.keys(WIPED).filter((m) => !cascading.includes(m));
    const delegate = (model: string) => model[0]!.toLowerCase() + model.slice(1);

    for (const model of byHand) {
      expect(source, model).toContain(
        `prisma.${delegate(model)}.deleteMany({ where: { userId } })`,
      );
    }
    // And the cascading ones are not deleted by hand, which would be the same rows twice
    // and would hide a missing cascade behind an explicit delete.
    for (const model of cascading) {
      expect(source, model).not.toContain(`prisma.${delegate(model)}.deleteMany`);
    }
  });

  /**
   * The one place the schema cannot sort it for us, so it is pinned by name.
   *
   * `investorProfile` is a column of `User`, and the rule "the User row stays" would keep
   * it. What it holds is the salary, the fixed expenses and the tax rate: hand-typed, the
   * most personal financial figures in the account, and the first thing named when this
   * was asked for. So the row stays and this column goes, and the columns beside it that
   * say who the reader is are never in the same write.
   */
  it('vide le questionnaire investisseur, et rien d autre de la ligne User', () => {
    const source = wipeSource();
    expect(source).toContain('investorProfile: Prisma.DbNull');
    // The only write to `user` is that one update. A `data: {` naming anything else of
    // the identity would be a different feature wearing this one's name.
    for (const column of [
      'email',
      'passwordHash',
      'username',
      'totpSecret',
      'totpEnabled',
      'recoveryCodes',
      'preferences',
      'role',
    ]) {
      expect(source, column).not.toContain(`${column}:`);
    }
  });
});
