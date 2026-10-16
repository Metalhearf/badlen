import { Body, Controller, Get, Param, Post, Query, UseGuards } from '@nestjs/common';
import { CurrentUser, Public, type AuthUser } from '../auth/decorators';
import { PrismaService } from '../prisma/prisma.service';
import { ValuationService } from '../accounts/valuation.service';
import { AccountsService } from '../accounts/accounts.service';
import { InsightsService } from '../insights/insights.service';
import { currentLocale } from '../common/request-locale';
import { TransactionsService } from '../transactions/transactions.service';
import { PositionsService } from '../positions/positions.service';
import { AnalyticsService } from '../analytics/analytics.service';
import { ImportService } from '../import/import.service';
import { CreateAccountDto, AddBalanceDto, AddHoldingDto } from '../accounts/dto';
import { ApiKeyGuard } from './api-key.guard';
import { ReadOnlyGuard } from '../auth/read-only.guard';
import { Scopes } from './scopes.decorator';
import { V1ImportDto } from './dto';
import { VALUATION_CURRENCY } from '../common/valuation-currency';
import { ymd } from '../common/date-utc';

/**
 * Programmatic surface, authenticated by a scoped API key: the reads, and the POSTs
 * below them that write for the MCP import path. `POST /v1/import/reconcile` is the one
 * POST that writes nothing, so a caller can see the duplicates before committing.
 *
 * Nothing here deletes, which is the property worth keeping: what a leaked key can do is
 * additive, and additive damage is damage a reader can still see and sort out. It does
 * not mean nothing is overwritten: `balance` upserts on (account, day), and `holdings`
 * writes the fund's TER onto the Asset, which every line of that fund then reads.
 *
 * The writes are behind write scopes of their own, so a key issued for reading cannot
 * reach them, and `public-api.controller.test.ts` holds that route by route.
 *
 * Each route is `@Public()`, so the global JwtAuthGuard skips it and no JWT cookie is
 * ever consulted; ApiKeyGuard is the only authenticator, verifying the bearer key,
 * checking the `@Scopes` and setting `req.user` from the key's owner.
 *
 * ReadOnlyGuard is named again beside it, second, and that order is the point: Nest runs
 * every global guard before a controller-scoped one, so the global pass sees no
 * `req.user` on a `@Public()` route and concludes there is nothing to protect. Declared
 * here it runs after ApiKeyGuard, on the user that guard resolved, and refuses a
 * read-only account exactly what the session surface refuses it, `import/reconcile`
 * included, since that list is an allow list. An ordinary key holder pays one indexed
 * lookup on the POSTs and none on the reads.
 *
 * Full URL under the global prefix: /api/v1/... These are static bearer credentials, so
 * serve over HTTPS in production; the app defaults to cleartext localhost.
 */
@Public()
@UseGuards(ApiKeyGuard, ReadOnlyGuard)
@Controller('v1')
export class PublicApiController {
  constructor(
    private readonly valuation: ValuationService,
    private readonly insights: InsightsService,
    private readonly transactions: TransactionsService,
    private readonly positions: PositionsService,
    private readonly analytics: AnalyticsService,
    private readonly prisma: PrismaService,
    private readonly accountsService: AccountsService,
    private readonly imports: ImportService,
  ) {}

  // --- Write surface (used by the MCP import tools) ---

  @Post('accounts')
  @Scopes('accounts:write')
  createAccount(@CurrentUser() user: AuthUser, @Body() dto: CreateAccountDto) {
    return this.accountsService.create(user.id, dto);
  }

  @Post('import')
  @Scopes('transactions:write')
  importTransactions(@CurrentUser() user: AuthUser, @Body() dto: V1ImportDto) {
    return this.imports.importCanonical(user.id, dto.accountId, dto.transactions);
  }

  // Dry run: reconcile a batch against the account (no writes) so the caller can
  // review duplicates / near-duplicates / questions before importing.
  @Post('import/reconcile')
  @Scopes('transactions:write')
  reconcile(@CurrentUser() user: AuthUser, @Body() dto: V1ImportDto) {
    return this.imports.reconcile(user.id, dto.accountId, dto.transactions);
  }

  @Post('accounts/:id/balance')
  @Scopes('accounts:write')
  setBalance(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: AddBalanceDto) {
    return this.accountsService.addBalance(user.id, id, dto);
  }

  /**
   * A purchase of a security this account already holds is written as a further line; a
   * purchase is named by its `entryDate`, `quantity`, `costBasis` and `feesTotal`, so a
   * call carrying an entry day is written once however many times it arrives and answers
   * with the line already there; without one, on a security already held, it is refused
   * instead and names the lines in place; and a second identical purchase on one day is
   * declared by setting `occurrence` to 2, which is as replayable as the first call.
   *
   * Only the first sentence reaches the generated reference, which is why the whole
   * contract is written as one.
   */
  @Post('accounts/:id/holdings')
  @Scopes('accounts:write')
  addHolding(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: AddHoldingDto) {
    // `true`: the caller cannot see the account, so count the purchase rather than take
    // the call at its word. Four calls that nobody saw once showed a portfolio at more
    // than twice its declared worth, back when this door wrote every one of them.
    return this.accountsService.addHolding(user.id, id, dto, true);
  }

  /**
   * The `pricing` block travels with every total this controller returns. On screen a
   * total resting on a missing price wears a marker; here the reader is a program, and a
   * bare `net` is the one thing it will restate as a fact. A line with no known price
   * weighs zero, so a source outage reads exactly like a portfolio that shrank.
   */
  @Get('net-worth')
  @Scopes('dashboard:read')
  async netWorth(@CurrentUser() user: AuthUser) {
    const v = await this.valuation.computeForUser(user.id);
    return { netWorth: v.netWorth, allocation: v.allocation, pricing: v.pricing };
  }

  @Get('accounts')
  @Scopes('accounts:read')
  async accounts(@CurrentUser() user: AuthUser) {
    const v = await this.valuation.computeForUser(user.id);
    return { accounts: v.accounts, pricing: v.pricing };
  }

  /**
   * `?lang=` still picks the language, and `Accept-Language` now picks it too: a key
   * holder scripting against this route sets a header far more readily than they
   * remember a parameter, and the cards were coming back in French for them.
   */
  @Get('insights')
  @Scopes('insights:read')
  insightsCards(@CurrentUser() user: AuthUser) {
    return this.insights.build(user.id, currentLocale());
  }

  /**
   * The most recent operations, as a bare array: a documented shape held by API keys
   * outside this repository, where the app's own route answers `{ rows, total }` instead.
   * `limit` is a parameter a caller can raise, and should this route ever need to say how
   * many there are, `page` is the method that knows.
   */
  @Get('transactions')
  @Scopes('transactions:read')
  recentTransactions(
    @CurrentUser() user: AuthUser,
    @Query('accountId') accountId?: string,
    @Query('limit') limit?: string,
  ) {
    const parsed = limit ? Number.parseInt(limit, 10) : undefined;
    const take = parsed && Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
    return this.transactions.list(user.id, accountId, take);
  }

  @Get('prices')
  @Scopes('prices:read')
  async prices(@CurrentUser() user: AuthUser) {
    const rows = await this.prisma.priceHistory.findMany({
      where: { asset: { userId: user.id }, currency: VALUATION_CURRENCY },
      orderBy: { date: 'desc' },
      select: {
        price: true,
        date: true,
        currency: true,
        asset: { select: { name: true, isin: true, ticker: true, kind: true } },
      },
    });
    // Keep only the most recent point per asset.
    const seen = new Set<string>();
    const latest = [];
    for (const r of rows) {
      const id = `${r.asset.name}|${r.asset.isin ?? ''}|${r.asset.ticker ?? ''}`;
      if (seen.has(id)) continue;
      seen.add(id);
      latest.push({
        name: r.asset.name,
        isin: r.asset.isin,
        ticker: r.asset.ticker,
        kind: r.asset.kind,
        price: r.price.toString(),
        currency: r.currency,
        date: ymd(r.date),
      });
    }
    return { prices: latest };
  }

  @Get('positions')
  @Scopes('positions:read')
  positionsList(@CurrentUser() user: AuthUser) {
    return this.positions.computeForUser(user.id);
  }

  @Get('performance')
  @Scopes('analytics:read')
  performance(@CurrentUser() user: AuthUser, @Query('rate') rate?: string) {
    return this.analytics.performance(user.id, parseRate(rate));
  }

  @Get('evolution')
  @Scopes('analytics:read')
  evolution(@CurrentUser() user: AuthUser, @Query('rate') rate?: string) {
    return this.analytics.build(user.id, parseRate(rate));
  }
}

/**
 * Parse an optional rate query param to a finite number, the way this controller parses
 * its other raw query strings by hand.
 *
 * Not because the controller sits outside the global ValidationPipe, which answers 400 on
 * an unknown key in any of the POST bodies above: the pipe has nothing to check a query
 * string against, since String is one of the native types it never validates.
 *
 * Declaring it `number` would only make the failure quieter, because the pipe coerces a
 * query param with `+value` and `?rate=abc` would arrive as NaN and travel into the
 * service's arithmetic. The finiteness test below is the whole validation, and returning
 * undefined lets the service apply its own default.
 */
function parseRate(rate?: string): number | undefined {
  if (rate === undefined) return undefined;
  const parsed = Number.parseFloat(rate);
  return Number.isFinite(parsed) ? parsed : undefined;
}
