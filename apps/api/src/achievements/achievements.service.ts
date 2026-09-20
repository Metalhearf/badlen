import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { OPENING_DATE_ACCOUNT_TYPES } from '@badlen/shared';
import { PrismaService } from '../prisma/prisma.service';
import { ACHIEVEMENTS, SIGNAL_KEYS, TIERS, type Facts, type Tier } from './registry';
import { msg, msgWith } from '../common/errors';
import { DEFAULT_SUB_CATEGORY_NAMES } from '../categories/default-taxonomy';
import { countCategorized } from '../transactions/categorized-share';

/** The accounts the opening-date criterion is about: open, and of a type whose date
 * the application reads. Written once and spread into both counts below. */
const NEEDS_OPENED_AT = {
  archivedAt: null,
  type: { in: [...OPENING_DATE_ACCOUNT_TYPES] },
};

interface AchievementState {
  key: string;
  tier: Tier;
  done: boolean;
  unlockedAt: string | null;
  /** Present on countable criteria only, and only once the target is meaningful. */
  current?: number;
  target?: number;
}

interface TierState {
  tier: Tier;
  done: number;
  total: number;
  complete: boolean;
  /** A tier is open once every tier before it is complete. Informational only: a
   * later tier is never closed, its achievements can be earned in any order. */
  open: boolean;
  achievements: AchievementState[];
}

export interface AchievementsResponse {
  tiers: TierState[];
  /** Highest tier whose predecessors are all complete too (0 = none yet). */
  reachedTier: number;
  done: number;
  total: number;
  pct: number;
  /** Unlocked but never shown to the user: what the celebration should announce. */
  unseen: string[];
}

const DAY_MS = 86_400_000;

/**
 * How long after registration a first read is still a welcome rather than a catch-up.
 *
 * A day, because the two things being told apart are an account created minutes ago and
 * an account whose data predates this list entirely, and nothing in between needs to be
 * resolved: an old account cannot grow younger, so widening this window can only ever
 * affect a reader whose account really is new, for whom everything the first read finds
 * is something they did today and worth a card.
 */
const WELCOME_WINDOW_MS = DAY_MS;

@Injectable()
export class AchievementsService {
  constructor(private readonly prisma: PrismaService) {}

  async build(userId: string): Promise<AchievementsResponse> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { isDemo: true, createdAt: true, investorProfile: true, totpEnabled: true },
    });
    if (!user) throw new NotFoundException(msg('user.notFound'));

    const [facts, stored] = await Promise.all([
      this.gatherFacts(userId, user),
      this.stored(userId),
    ]);

    // Criteria met right now only because the reader has nothing to do about them. They
    // are shown as met and left off the file, so the line goes back to being asked for
    // on the day it starts applying. See `nothingToDo` in the registry.
    const unearned = new Set<string>();
    const states: AchievementState[] = ACHIEVEMENTS.map((def) => {
      const progress = def.progress?.(facts);
      const derived = def.done ?? (progress ? () => progress.current >= progress.target : null);
      // Earned once, kept for good. A stored row wins over what the criterion says
      // today, and a criterion satisfied today earns the row: the two are an OR and
      // never a replacement.
      //
      // This is what makes progression a history rather than a state of the account.
      // Before, a derived criterion was re-evaluated on every read and could therefore
      // be taken back: deleting every account unticked "first account", turning 2FA off
      // unticked "2FA enabled", importing a batch of uncategorized operations unticked
      // "80% categorized". Making a line the reader has already been congratulated for
      // disappear reads as a punishment for a legitimate act, and none of those acts is
      // one the application wants to discourage.
      //
      // The consequence is stated rather than hidden: an account with nothing in it can
      // show "first account" ticked. That is not a bug, it is the sentence "you have
      // done this once" and it stays true. Starting over is a deliberate gesture, the
      // reset below, and it is the only thing that empties the list.
      const done = stored.has(def.key) || (derived ? derived(facts) : false);
      if (!stored.has(def.key) && def.nothingToDo?.(facts)) unearned.add(def.key);
      const row = stored.get(def.key);
      return {
        key: def.key,
        tier: def.tier,
        done,
        unlockedAt: row?.unlockedAt.toISOString() ?? null,
        ...(progress && progress.target > 0
          ? { current: progress.current, target: progress.target }
          : {}),
      };
    });

    // Date the unlocks we have just observed, and decide whether they are worth a card.
    // The demo account is read-only, so nothing is written for it: its criteria are
    // still evaluated against its real seeded data, they just carry no date.
    const fresh = user.isDemo
      ? []
      : states.filter((s) => s.done && !stored.has(s.key) && !unearned.has(s.key));
    if (fresh.length) {
      const now = new Date();
      // An existing reader can satisfy a dozen criteria the first time the page opens,
      // and being greeted by a burst of celebrations for their own past is what this
      // guards against. Two things have to be told apart, and a row count tells neither.
      //
      // A first read is what a stored *derived* key answers. It cannot be `stored.size`:
      // `record` writes a signal row before this method has ever run whenever the reader
      // picks a theme on their way in, and one such row makes the very first read look
      // like a later one, so the whole retroactive burst fires after all. Only this
      // method writes a derived key, and it always writes at least `account_created`,
      // so one derived key on file is exactly "this has run before".
      //
      // And a genuinely new account is welcomed rather than silenced. It walks the same
      // path as an old one, so without the second test "create your account" is silenced
      // on the one day it means something. The registration date is what separates an
      // account created minutes ago from an old one being read for the first time, and
      // on a new one nothing found here is retroactive: it all happened today.
      const firstRead = ![...stored.keys()].some((key) => !SIGNAL_KEYS.has(key));
      const newcomer = now.getTime() - user.createdAt.getTime() < WELCOME_WINDOW_MS;
      const seenAt = firstRead && !newcomer ? now : null;
      await this.prisma.userAchievement.createMany({
        data: fresh.map((s) => ({ userId, key: s.key, unlockedAt: now, seenAt })),
        skipDuplicates: true,
      });
      for (const s of fresh) {
        s.unlockedAt = now.toISOString();
        if (!seenAt) stored.set(s.key, { unlockedAt: now, seenAt: null });
      }
    }

    const tiers: TierState[] = TIERS.map((tier) => {
      const items = states.filter((s) => s.tier === tier);
      const done = items.filter((s) => s.done).length;
      return {
        tier,
        done,
        total: items.length,
        complete: done === items.length,
        open: true, // recomputed below, once every tier is known
        achievements: items,
      };
    });
    let reachedTier = 0;
    for (const t of tiers) {
      t.open = t.tier === 1 || reachedTier >= t.tier - 1;
      if (t.complete && reachedTier === t.tier - 1) reachedTier = t.tier;
    }

    const done = states.filter((s) => s.done).length;
    const unseen = states
      .filter((s) => s.done && stored.get(s.key)?.seenAt === null)
      .map((s) => s.key);

    return {
      tiers,
      reachedTier,
      done,
      total: states.length,
      pct: Math.round((done / states.length) * 100),
      unseen,
    };
  }

  /** Records a fact the API cannot observe on its own (a theme picked, a chapter
   * finished, the data exported). Unknown keys and derived criteria are refused. */
  async record(userId: string, key: string): Promise<void> {
    if (!SIGNAL_KEYS.has(key)) {
      throw new BadRequestException(msgWith('achievement.unknownSignal', key));
    }
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { isDemo: true },
    });
    if (!user || user.isDemo) return;
    await this.prisma.userAchievement.upsert({
      where: { userId_key: { userId, key } },
      create: { userId, key },
      update: {}, // already earned: keep the original date
    });
  }

  /**
   * Forgets every recorded unlock, and the only thing in the application that does.
   *
   * A criterion the user's own data still satisfies is re-earned on the very next read
   * (its date restarts, that is all), so there is no way to end up owing a step that
   * cannot be redone: "create your account" comes back ticked by itself.
   *
   * The four course criteria come back too, although they are signals and not derived,
   * and they are the exception worth naming: this deletes the unlocks and never the
   * progress they were reported from, which lives in its own row that this deletion
   * never joins. Emptying it is a separate gesture, `DELETE /course/progress`, and a
   * restore can overwrite it. The browser reports `course_first_section`,
   * `course_chapter_1`, `course_chapters_4` and `course_done` again from that stored
   * progress the next time the reader lands on the course, with no section to tick a
   * second time.
   *
   * What goes back to zero for good is the rest of the reported facts (theme picked,
   * privacy tried, pages visited, simulator opened, data exported), each of which waits
   * for its own gesture to be made again, and the criteria that were true once and are
   * not any more.
   *
   * That last part is why this is a deliberate gesture behind a confirmation rather
   * than something the application does on its own: nothing else takes a line back.
   */
  async reset(userId: string): Promise<{ cleared: number }> {
    const { count } = await this.prisma.userAchievement.deleteMany({ where: { userId } });
    return { cleared: count };
  }

  /** Marks celebrations as shown. Without keys, everything pending is cleared. */
  async markSeen(userId: string, keys?: string[]): Promise<void> {
    await this.prisma.userAchievement.updateMany({
      where: { userId, seenAt: null, ...(keys?.length ? { key: { in: keys } } : {}) },
      data: { seenAt: new Date() },
    });
  }

  private async stored(userId: string) {
    const rows = await this.prisma.userAchievement.findMany({
      where: { userId },
      select: { key: true, unlockedAt: true, seenAt: true },
    });
    return new Map(rows.map((r) => [r.key, { unlockedAt: r.unlockedAt, seenAt: r.seenAt }]));
  }

  private async gatherFacts(
    userId: string,
    user: { createdAt: Date; investorProfile: unknown; totpEnabled: boolean },
  ): Promise<Facts> {
    const [
      accounts,
      valuedAccounts,
      openAccounts,
      accountsNeedingOpenedAt,
      accountsMissingOpenedAt,
      filing,
      categoryRules,
      subCategories,
      snapshotSpan,
    ] = await Promise.all([
      this.prisma.account.count({ where: { userId } }),
      this.prisma.account.count({
        where: {
          userId,
          OR: [{ holdings: { some: {} } }, { manualBalances: { some: {} } }],
        },
      }),
      this.prisma.account.count({ where: { userId, archivedAt: null } }),
      // Both halves of the opening-date criterion read the same narrow population: the
      // open accounts whose date the application does something with. The denominator
      // the reader is shown has to come from that same `where`, or the bar counts a
      // wallet it will never ask for.
      this.prisma.account.count({ where: { userId, ...NEEDS_OPENED_AT } }),
      this.prisma.account.count({ where: { userId, ...NEEDS_OPENED_AT, openedAt: null } }),
      // The filing counts both this page and the completeness card of /insights are
      // measured on, read from the one place that counts them (`countCategorized`).
      countCategorized(this.prisma, userId),
      this.prisma.categoryRule.count({ where: { userId } }),
      // Sub-categories the reader made, which is what the badge asks for. Counting
      // every one of them was the same question while the defaults were ten flat
      // names; the tree hands out eighty-seven on the first visit, so the badge was
      // won before the account had a transaction in it. A name the seeding never
      // wrote is one the reader typed, including a default one they renamed.
      this.prisma.category.count({
        where: { userId, parentId: { not: null }, name: { notIn: DEFAULT_SUB_CATEGORY_NAMES } },
      }),
      this.prisma.netWorthSnapshot.aggregate({
        where: { userId },
        _min: { date: true },
        _max: { date: true },
      }),
    ]);

    const profile = user.investorProfile;
    // History available to the evolution chart: the span of the recorded points when
    // the reconstruction reaches back further than the account itself. Operations
    // play no part here, imported or typed; only a recorded point does.
    const from = snapshotSpan._min.date;
    const to = snapshotSpan._max.date;
    const spanDays = from && to ? Math.floor((to.getTime() - from.getTime()) / DAY_MS) : 0;
    const sinceSignup = Math.floor((Date.now() - user.createdAt.getTime()) / DAY_MS);

    return {
      accounts,
      valuedAccounts,
      openAccounts,
      accountsNeedingOpenedAt,
      accountsMissingOpenedAt,
      transactions: filing.total,
      categorizedTransactions: filing.categorized,
      categoryRules,
      subCategories,
      hasInvestorProfile:
        !!profile && typeof profile === 'object' && Object.keys(profile).length > 0,
      totpEnabled: user.totpEnabled,
      daysTracked: Math.max(0, spanDays, sinceSignup),
    };
  }
}
