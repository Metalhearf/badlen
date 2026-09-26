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
 * Programmatic surface, authenticated by a scoped API key: eight reads, and the four
 * POSTs below them that write.
 *
 * It was read-only when it was written and stopped being so when the MCP import tools
 * arrived. `POST /v1/accounts` creates an account, `POST /v1/import` writes operations
 * into one, `POST /v1/accounts/:id/balance` records a dated balance and
 * `POST /v1/accounts/:id/holdings` adds a line. `POST /v1/import/reconcile` is the one
 * POST that writes nothing, on purpose, so a caller can see the duplicates before
 * committing to them.
 *
 * Nothing here deletes, and that is the property worth keeping: what a leaked key can
 * do is additive, and additive damage is damage a reader can still see and sort out.
 * It does not mean nothing is overwritten. `balance` upserts on (account, day), so a
 * second call for a day already recorded replaces the amount rather than stacking a
 * row, and `holdings` writes the fund's TER onto the Asset, which every line of that
 * fund then reads.
 *
 * The four are behind write scopes of their own (`accounts:write`,
 * `transactions:write`), so a key issued for reading cannot reach them.
 * `public-api.controller.test.ts` holds that route by route.
 *
 * Each route is marked @Public() so the global JwtAuthGuard skips it entirely
 * (no JWT cookie is ever consulted here), and then ApiKeyGuard is the only
 * authenticator: it verifies the bearer key, checks the required @Scopes and
 * sets req.user from the key's owner. A logged-in browser session cannot reach
 * these routes without also presenting a valid bearer key.
 *
 * ReadOnlyGuard is named again beside it, second, and that order is the whole point.
 * It is one of the three global guards in app.module.ts, Nest runs every global guard
 * before a controller-scoped one, and it reads `req.user` -- which nothing has set at
 * that moment on a @Public() route. So the global pass concluded "public route, nothing
 * to protect" and the four writes below were outside it entirely: a demonstration
 * account holding a key created accounts and imported operations by bearer while the
 * same writes were refused to it by session. Declared here it runs after ApiKeyGuard,
 * on the user that guard resolved from the key, and the refusal is the same one the
 * session surface gets. `demo-read-only.test.ts` boots a real application to hold that
 * ordering, because a hand-built ExecutionContext cannot see it.
 *
 * That refusal covers `import/reconcile` too, which writes nothing. The guard's list of
 * what a read-only account may still POST is an allow list, and a route stays off it
 * until somebody argues it on; nothing asks for a demonstration to dry-run an import.
 * An ordinary key holder is untouched: the guard reads `isDemo` off the key's owner and
 * returns, one indexed lookup on the five POSTs and none at all on the reads.
 *
 * Full URL under the global "api" prefix: /api/v1/...
 * These are static bearer credentials: serve over HTTPS in production. The app
 * defaults to cleartext localhost (COOKIE_SECURE=false, WEB_ORIGIN localhost).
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

  @Post('accounts/:id/holdings')
  @Scopes('accounts:write')
  addHolding(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: AddHoldingDto) {
    return this.accountsService.addHolding(user.id, id, dto);
  }

  /**
   * The `pricing` block travels with every total this controller returns.
   *
   * On screen a total that rests on a missing price wears a marker and a sentence
   * saying so; here the reader is a program, and a bare `net` is the one thing it
   * will restate as a fact. A line with no known price weighs zero in these figures,
   * so a source outage reads exactly like a portfolio that shrank. `pricing` is what
   * makes the two distinguishable: how many lines are priced, how many are not, and
   * the oldest price date the figures rest on.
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
   * The most recent operations, as a bare array, which is what this route has always
   * answered and what it keeps answering.
   *
   * The app's own route now returns `{ rows, total }` instead, because the screen printing
   * a slice's length as a total was lying to a reader. Nothing forces the same change
   * here: this is a documented shape held by API keys outside the repository, `limit` was
   * already a parameter a caller could raise, and `TransactionsService.list` still cuts
   * the same slice it always did. Should this route ever need to say how many there are,
   * `page` is the method that knows.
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
 * Parse an optional rate query param to a finite number, mirroring how this
 * controller parses its other raw query strings by hand.
 *
 * Not because the controller sits outside the ValidationPipe: `main.ts` installs one
 * globally, with `whitelist` and `forbidNonWhitelisted`, and it is what answers 400 on
 * an unknown key in any of the five POST bodies above. The pipe simply has nothing to
 * check a query string against. `rate` is declared `string`, and String is one of the
 * native types the pipe never validates; with `transform` on it only re-stringifies the
 * value and hands it over as it came.
 *
 * Declaring it `number` would not move the check into the pipe either, it would only
 * make the failure quieter: on a query param the pipe coerces with `+value`, so
 * `?rate=abc` would arrive as NaN and travel on into the service's arithmetic rather
 * than being refused. The finiteness test below is the whole of the validation this
 * param gets, and returning undefined on a bad one is what lets the service apply its
 * own default instead. `public-api.controller.test.ts` pins both halves.
 */
function parseRate(rate?: string): number | undefined {
  if (rate === undefined) return undefined;
  const parsed = Number.parseFloat(rate);
  return Number.isFinite(parsed) ? parsed : undefined;
}
