import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { Decimal } from 'decimal.js';
import { accountCategoryOf, round2 } from '@badlen/shared';
import { DB, type Db } from '../prisma/db';
import {
  PositionsService,
  type CompositionAsset,
  type PositionsResponse,
} from '../positions/positions.service';
import { FUND_KINDS, INVESTED_KINDS, projectOngoingCharges } from '../fees/projection';
import { msg } from '../common/errors';

type Line = PositionsResponse['positions'][number];

/** One sector, and the share of the analysed value that sits in it. */
interface SectorWeight {
  /** The source's own key (`technology`, `financial_services`, ...), translated on screen. */
  key: string;
  /** Percentage of `sectorCoverageValue`, so these add up to 100. */
  pct: number;
}

/** What the Analyse tab of one category or one account is drawn from. */
export interface ScopeAnalysis {
  /** Every line the scope holds, whatever its kind. Zero means an empty scope. */
  heldLines: number;
  /**
   * The lines an ongoing charge and a sector breakdown can be read off at all: funds,
   * ETFs and shares. A crypto wallet holds lines and none of them are these, which is a
   * different sentence from holding nothing, so both counts travel.
   */
  investedLines: number;
  /** What those lines are worth, and the base of everything below. */
  investedValue: number;
  /** The part of that value whose line declares an ongoing charge. */
  ratedValue: number;
  /** Value-weighted ongoing charge over `ratedValue`, null when nothing declares one. */
  avgTer: number | null;
  projected: { years: number; ter: number; amount: number };
  /** The projected cost accumulating year by year; its last point is `projected.amount`. */
  costCurve: { year: number; cost: number }[];
  /** Largest first, over the analysed value rather than over `investedValue`. */
  sectors: SectorWeight[];
  /** The value the sector shares were computed over, in euros. */
  sectorCoverageValue: number;
  /** That value as a percentage of `investedValue`: what the shares actually cover. */
  sectorCoverage: number;
  /** Oldest day the sector data was fetched on (ISO), null when there is none. */
  sectorsAsOf: string | null;
}

/**
 * How many securities are looked up at once when a scope's sector breakdown is missing
 * from the cache. One keyless call per security, so this is about being a considerate
 * client rather than about this server's capacity. Cached lines never reach the fetch.
 */
const LOOKUP_CONCURRENCY = 4;

/**
 * The Analyse tab of a category and of an account: what the scope costs to hold, and what
 * it is made of.
 *
 * One service for both levels, like the Performance tab beside it: a category and an
 * account are the same question a scale apart, so `forCategory` and `forAccount` differ
 * only in which lines they hand to `analyse`.
 *
 * The fee reading is `projectOngoingCharges`, the rule the fees page runs on, over this
 * scope's invested lines. Nothing about the cost of holding is restated here.
 *
 * The sector reading is the per-line breakdown the positions page shows, weighted by
 * value. It is deliberately not completed by guesswork: a line the source has no
 * breakdown for is left out of the shares rather than folded into an "other" sector that
 * would read as a sector. What that leaves uncovered is measured (`sectorCoverage`) and
 * said on screen, because shares adding up to 100 % of three quarters of a portfolio are
 * true only while the three quarters is printed next to them.
 *
 * Geography is absent, and that is the honest answer: the keyless source exposes a fund's
 * sectors and its top holdings and no country split, and deriving one from a fund's name
 * or its domicile would put an unsupported number on somebody's money.
 */
@Injectable()
export class ScopeAnalysisService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly positions: PositionsService,
  ) {}

  /**
   * One category, told apart by `accountCategoryOf`, the same mapping the rest of the
   * product groups by, so this screen and the accounts list cannot disagree about which
   * category a line is in. A category is not a row anybody owns: what is cloistered is the
   * lines, and those come from the reader's own positions.
   *
   * No line held today can reach the kind the two groupings disagree about. It is called
   * all the same, because a scope told apart by a second answer to the same question is
   * the shape of the defect whether or not today's data walks into it.
   */
  async forCategory(userId: string, key: string): Promise<ScopeAnalysis> {
    const { positions } = await this.positions.computeForUser(userId);
    return this.analyse(
      positions.filter((p) => accountCategoryOf({ type: p.accountType }) === key),
    );
  }

  /** One account of this reader's, or 404. */
  async forAccount(userId: string, accountId: string): Promise<ScopeAnalysis> {
    const account = await this.db.orm.public.Account.where({ id: accountId, userId })
      .select('id')
      .first();
    if (!account) throw new NotFoundException(msg('account.notFound'));
    const { positions } = await this.positions.computeForUser(userId);
    return this.analyse(positions.filter((p) => p.accountId === accountId));
  }

  private async analyse(lines: Line[]): Promise<ScopeAnalysis> {
    const invested = lines.filter((p) => INVESTED_KINDS.includes(p.kind));
    // Sectors cover every invested line, the ongoing charge only the funds: a share has none.
    const { investedValue } = projectOngoingCharges(invested);
    const { ratedValue, avgTer, projected, costCurve } = projectOngoingCharges(
      invested.filter((p) => FUND_KINDS.includes(p.kind)),
    );

    const { sectors, coverage, asOf } = await this.sectorSplit(invested);

    return {
      heldLines: lines.length,
      investedLines: invested.length,
      investedValue: round2(investedValue),
      ratedValue: round2(ratedValue),
      avgTer,
      projected,
      costCurve,
      sectors,
      sectorCoverageValue: round2(coverage),
      sectorCoverage: investedValue.gt(0) ? round2(coverage.div(investedValue).mul(100)) : 0,
      sectorsAsOf: asOf,
    };
  }

  /**
   * The scope's lines resolved to sector shares, weighted by what each line is worth.
   *
   * The same ETF can be held on two accounts, so the lookup is keyed by security and the
   * values added: asking the source twice for one symbol is a wasted call and a chance for
   * the two answers to differ. A line worth nothing is skipped, since it would weigh zero
   * and its lookup would buy nothing.
   *
   * Each fund's weights are renormalised over their own total before being scaled by its
   * value: the source rounds each sector, so they add up to a little over or under a
   * hundred and the fund would weigh slightly more or less than it is worth.
   */
  private async sectorSplit(invested: Line[]): Promise<{
    sectors: SectorWeight[];
    coverage: Decimal;
    asOf: string | null;
  }> {
    const priced = invested.filter((p) => p.value !== null && new Decimal(p.value).gt(0));
    if (priced.length === 0) return { sectors: [], coverage: new Decimal(0), asOf: null };

    const holdings = await this.db.orm.public.Holding.where((h) => h.id.in(priced.map((p) => p.id)))
      .select('id')
      .include('asset', (a) =>
        a.select('id', 'userId', 'kind', 'ticker', 'composition', 'compositionFetchedAt'),
      )
      .all();

    const lineOf = new Map(priced.map((p) => [p.id, p]));
    const bySecurity = new Map<string, { asset: CompositionAsset; value: Decimal }>();
    for (const h of holdings) {
      const line = lineOf.get(h.id);
      // A refined include is typed nullable whatever the relation; `assetId` is required.
      if (!line || !h.asset) continue;
      const seen = bySecurity.get(h.asset.id);
      if (seen) seen.value = seen.value.plus(line.value!);
      else bySecurity.set(h.asset.id, { asset: h.asset, value: new Decimal(line.value!) });
    }

    const entries = [...bySecurity.values()];
    const found = await mapWithLimit(entries, LOOKUP_CONCURRENCY, async (entry) => ({
      value: entry.value,
      composition: await this.positions.compositionForAsset(entry.asset),
    }));

    const weights = new Map<string, Decimal>();
    let coverage = new Decimal(0);
    let asOf: string | null = null;
    for (const { value, composition } of found) {
      if (!composition || composition.sectors.length === 0) continue;
      const total = composition.sectors.reduce((s, x) => s.plus(x.pct), new Decimal(0));
      if (!total.gt(0)) continue;
      coverage = coverage.plus(value);
      if (asOf === null || composition.fetchedAt < asOf) asOf = composition.fetchedAt;
      for (const sector of composition.sectors) {
        const share = value.mul(sector.pct).div(total);
        weights.set(sector.key, (weights.get(sector.key) ?? new Decimal(0)).plus(share));
      }
    }
    if (!coverage.gt(0)) return { sectors: [], coverage: new Decimal(0), asOf: null };

    const sectors = [...weights.entries()]
      .map(([key, eur]) => ({ key, pct: round2(eur.div(coverage).mul(100)) }))
      .filter((s) => s.pct > 0)
      .sort((a, b) => b.pct - a.pct);
    return { sectors, coverage, asOf };
  }
}

/** `Promise.all` with a ceiling on how many run at once, results in input order. */
async function mapWithLimit<T, R>(
  items: T[],
  limit: number,
  run: (item: T) => Promise<R>,
): Promise<R[]> {
  const out: R[] = new Array<R>(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await run(items[i]!);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}
