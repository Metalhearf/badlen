/**
 * What `DELETE /data/financial` takes away, model by model, and why.
 *
 * A module and not a constant inside a test, because two files read it: wipe-coverage
 * holds it against schema.prisma so a model added tomorrow cannot stay unfiled, and the
 * same file runs the erasure against an in-process PostgreSQL and asks every model on the
 * first list to be empty afterwards. A table named here and forgotten in the service is what
 * that second reading catches, and nothing else in this repository can: an erasure that
 * quietly leaves a table behind looks exactly like one that took it, from the outside and
 * from the answer it returns, and the table it left is a table of somebody's money.
 *
 * The two lists are not symmetric in what they cost to get wrong. A model wrongly in
 * `KEPT` leaves financial data behind after a reader asked for it to be gone, which is the
 * defect this whole feature exists to prevent; `Credential` is the sharpest case, being
 * encrypted exchange keys. A model wrongly in `WIPED` destroys something a reader did not
 * ask to lose, and `User`, `ApiKey` and `RefreshToken` are why the erasure is a different
 * route from deleting the account at all.
 *
 * `AppSetting` is on neither list and has its own line below: it belongs to whoever runs
 * the server, not to a reader, so it is not this route's business either way.
 */

/** A model the erasure empties, and how its rows are reached from the reader. */
export const WIPED: Record<string, string> = {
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
  Credential:
    'Deleted by userId, and this is the line that matters most: encrypted provider keys and ' +
    'wallet secrets. An erasure that leaves an exchange key behind is not an erasure.',
  Goal:
    'Deleted by userId. A goal is a target in euros, a monthly expense and the accounts that ' +
    'fund it: leaving it would leave a statement of what the reader earns and spends, pointing ' +
    'at accounts that are going, which is exactly the shape of thing this route removes.',
};

/** A model the erasure leaves alone, and why leaving it is right. */
export const KEPT: Record<string, string> = {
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
  HandOver:
    'The letter to the relatives is words the reader wrote, not a figure: erasing the accounts ' +
    'empties its list on its own, and the reader can rewrite or clear the rest in Settings.',
  Relay:
    'Who receives the letter is not a figure, and an erasure is no sign of death: the relay ' +
    'keeps running, now with no accounts to list, until its owner stops it.',
  RelayEvent: 'The journal of the relay above, kept with it.',
  ShareLink:
    'Links the reader made by hand, each with a promise to someone about what it shows. An ' +
    'erasure leaves them answering from an estate with nothing in it, and revoking them is ' +
    'a button of its own on the Access tab.',
  LifeEvent:
    'What the reader said about their own life, a marriage or a child: not a figure, and ' +
    'erasing accounts does not undo it. Each one has its own delete on Parcours, and a ' +
    'linked account that goes simply leaves the event unlinked.',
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
export const NEITHER: Record<string, string> = {
  AppSetting:
    'A setting of the instance and not of a reader: whether registration is open is not ' +
    'somebody money. No route scoped to a user has any business writing it.',
};

/**
 * The models the service has to name itself, by the name the client gives them
 * (`db.orm.public.<Model>`), which is also their table's.
 *
 * The rest of `WIPED` is carried by the schema's referential actions: that half is proved
 * against a PostgreSQL server in common/tenant-isolation.live.test.ts.
 */
export function deletedByHand(): string[] {
  return Object.entries(WIPED)
    .filter(([, reason]) => !reason.startsWith('Cascades from'))
    .map(([model]) => model);
}
