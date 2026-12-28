import { BadRequestException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { or } from '@prisma/orm-postgres/orm-client';
import { OPENING_DATE_ACCOUNT_TYPES } from '@badlen/shared';
import { DB, type Db } from '../prisma/db';
import { ACHIEVEMENTS, SIGNAL_KEYS, TIERS, type Facts, type Tier } from './registry';
import { msg, msgWith } from '../common/errors';
import { DEFAULT_SUB_CATEGORY_NAMES } from '../categories/default-taxonomy';
import { countCategorized } from '../transactions/categorized-share';
import { sanitizeLessons } from '../course/course.service';

interface AchievementState {
  key: string;
  tier: Tier;
  done: boolean;
  unlockedAt: string | null;
  /** Never holds a tier back; see `AchievementDef.cosmetic`. */
  cosmetic?: boolean;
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
  /** Highest tier whose predecessors are all passed too, a cosmetic line not counting (0 = none yet). */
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
  constructor(@Inject(DB) private readonly db: Db) {}

  async build(userId: string): Promise<AchievementsResponse> {
    const user = await this.db.orm.public.User.where({ id: userId })
      .select('isDemo', 'createdAt', 'investorProfile', 'totpEnabled')
      .first();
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
      // Earned once, kept for good: a stored row and a criterion satisfied today are an
      // OR and never a replacement, which makes progression a history rather than a state
      // of the account. Re-evaluated on every read, a derived criterion is taken back by
      // deleting an account or turning 2FA off, and a congratulation withdrawn for a
      // legitimate act reads as a punishment.
      //
      // The consequence, stated rather than hidden: an empty account can show "first
      // account" ticked, because "you have done this once" stays true. The reset below is
      // the only thing that empties the list.
      const done = stored.has(def.key) || (derived ? derived(facts) : false);
      if (!stored.has(def.key) && def.nothingToDo?.(facts)) unearned.add(def.key);
      const row = stored.get(def.key);
      return {
        key: def.key,
        tier: def.tier,
        done,
        unlockedAt: row?.unlockedAt.toISOString() ?? null,
        ...(def.cosmetic ? { cosmetic: true } : {}),
        ...(progress && progress.target > 0
          ? { current: progress.current, target: progress.target }
          : {}),
      };
    });

    // Date the unlocks we have just observed, and decide whether they are worth a card.
    // Nothing is written for the demo account, whose ticks the web app keeps in the
    // browser: its criteria are still evaluated against its seeded data, undated.
    const fresh = user.isDemo
      ? []
      : states.filter((s) => s.done && !stored.has(s.key) && !unearned.has(s.key));
    if (fresh.length) {
      const now = new Date();
      // An existing reader can satisfy a dozen criteria the first time the page opens,
      // and a burst of celebrations for their own past is what this guards against. Two
      // things have to be told apart and a row count tells neither.
      //
      // A first read is what a stored derived key answers, not `stored.size`: `record`
      // writes a signal row before this method has ever run, and one such row would make
      // the first read look like a later one. Only this method writes a derived key, and
      // it always writes at least `account_created`.
      //
      // And a genuinely new account is welcomed rather than silenced, since it walks the
      // same path as an old one. The registration date is what separates the two, and on
      // a new account nothing found here is retroactive.
      const firstRead = ![...stored.keys()].some((key) => !SIGNAL_KEYS.has(key));
      const newcomer = now.getTime() - user.createdAt.getTime() < WELCOME_WINDOW_MS;
      const seenAt = firstRead && !newcomer ? now : null;
      await this.db.orm.public.UserAchievement.createAndCount(
        fresh.map((s) => ({ userId, key: s.key, unlockedAt: now, seenAt })),
        { onConflict: 'skip' },
      );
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
      const passed = t.achievements.every((a) => a.done || a.cosmetic);
      if (passed && reachedTier === t.tier - 1) reachedTier = t.tier;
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
    const user = await this.db.orm.public.User.where({ id: userId }).select('isDemo').first();
    if (!user || user.isDemo) return;
    await this.db.orm.public.UserAchievement.upsert({
      create: { userId, key },
      update: {}, // already earned: keep the original date
      conflictOn: ['userId', 'key'],
    });
  }

  /**
   * Forgets every recorded unlock, and the only thing in the application that does.
   *
   * A criterion the reader's own data still satisfies is re-earned on the next read, its
   * date restarting, so there is no way to end up owing a step that cannot be redone.
   *
   * The course criteria come back too although they are signals: this deletes the unlocks
   * and never the progress they were reported from, which lives in its own row and is
   * emptied by `DELETE /course/progress`. The browser reports them again from that stored
   * progress, with no section to tick a second time.
   *
   * What goes back to zero for good is the rest of the reported facts, each waiting for
   * its own gesture to be made again, and the criteria that were true once and are not
   * any more. Which is why this sits behind a confirmation: nothing else takes a line
   * back.
   */
  async reset(userId: string): Promise<{ cleared: number }> {
    const cleared = await this.db.orm.public.UserAchievement.where({ userId }).deleteAndCount();
    return { cleared };
  }

  /** Marks celebrations as shown. Without keys, everything pending is cleared. */
  async markSeen(userId: string, keys?: string[]): Promise<void> {
    await this.db.orm.public.UserAchievement.where({ userId, seenAt: null })
      .with((q) => !!keys?.length && q.where((a) => a.key.in(keys)))
      .updateAndCount({ seenAt: new Date() });
  }

  private async stored(userId: string) {
    const rows = await this.db.orm.public.UserAchievement.where({ userId })
      .select('key', 'unlockedAt', 'seenAt')
      .all();
    return new Map(rows.map((r) => [r.key, { unlockedAt: r.unlockedAt, seenAt: r.seenAt }]));
  }

  private async gatherFacts(
    userId: string,
    user: { createdAt: Date; investorProfile: unknown; totpEnabled: boolean },
  ): Promise<Facts> {
    const orm = this.db.orm.public;
    // The accounts the opening-date criterion is about: open, and of a type whose date
    // the application reads. Written once and read by both counts below.
    const needsOpenedAt = orm.Account.where({ userId, archivedAt: null }).where((a) =>
      a.type.in([...OPENING_DATE_ACCOUNT_TYPES]),
    );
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
      course,
      lifeEvents,
      cushions,
    ] = await Promise.all([
      n(orm.Account.where({ userId }).aggregate((a) => ({ n: a.count() }))),
      n(
        orm.Account.where({ userId })
          .where((a) => or(a.holdings.some(), a.manualBalances.some()))
          .aggregate((a) => ({ n: a.count() })),
      ),
      n(orm.Account.where({ userId, archivedAt: null }).aggregate((a) => ({ n: a.count() }))),
      // Both halves of the opening-date criterion read the same narrow population: the
      // open accounts whose date the application does something with. The denominator
      // the reader is shown has to come from that same filter, or the bar counts a
      // wallet it will never ask for.
      n(needsOpenedAt.aggregate((a) => ({ n: a.count() }))),
      n(needsOpenedAt.where({ openedAt: null }).aggregate((a) => ({ n: a.count() }))),
      // The filing counts both this page and the completeness card of /insights are
      // measured on, read from the one place that counts them (`countCategorized`).
      countCategorized(this.db, userId),
      n(orm.CategoryRule.where({ userId }).aggregate((a) => ({ n: a.count() }))),
      // Sub-categories the reader made, which is what the badge asks for. Counting
      // every one of them was the same question while the defaults were ten flat
      // names; the tree hands out eighty-seven on the first visit, so the badge was
      // won before the account had a transaction in it. A name the seeding never
      // wrote is one the reader typed, including a default one they renamed.
      n(
        orm.Category.where({ userId })
          .where((c) => c.parentId.isNotNull())
          .where((c) => c.name.notIn(DEFAULT_SUB_CATEGORY_NAMES))
          .aggregate((a) => ({ n: a.count() })),
      ),
      orm.NetWorthSnapshot.where({ userId }).aggregate((a) => ({
        min: a.min('date'),
        max: a.max('date'),
      })),
      orm.CourseProgress.where({ userId }).select('lessons').first(),
      // Typed events only: the markers drawn from accounts, loans or the profile take no gesture.
      n(orm.LifeEvent.where({ userId }).aggregate((a) => ({ n: a.count() }))),
      n(orm.Goal.where({ userId, kind: 'cushion' }).aggregate((a) => ({ n: a.count() }))),
    ]);

    const profile = user.investorProfile;
    // History available to the evolution chart: the span of the recorded points when
    // the reconstruction reaches back further than the account itself. Operations
    // play no part here, imported or typed; only a recorded point does.
    const from = snapshotSpan.min;
    const to = snapshotSpan.max;
    const spanDays = from && to ? Math.floor((to.getTime() - from.getTime()) / DAY_MS) : 0;
    const sinceSignup = Math.floor((Date.now() - user.createdAt.getTime()) / DAY_MS);

    const reviews = Object.values(sanitizeLessons(course?.lessons)?.reviews ?? {});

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
      reviews: reviews.length,
      // Step 0 is a miss waiting; any later step was answered right at least once.
      reviewsPassed: reviews.filter((r) => r.step >= 1).length,
      lifeEvents,
      hasCushion: cushions > 0,
    };
  }
}

/** The `n` of a counting aggregate. */
async function n(result: PromiseLike<{ n: number }>): Promise<number> {
  return (await result).n;
}
