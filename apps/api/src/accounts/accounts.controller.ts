import { Body, Controller, Delete, Get, Param, Patch, Post, Put, Query } from '@nestjs/common';
import { type TimeWindow } from '@badlen/shared';
import { CurrentUser, type AuthUser } from '../auth/decorators';
import { AccountsService } from './accounts.service';
import { AccountPerformanceService } from './account-performance.service';
import { ValuationService } from './valuation.service';
import { SnapshotsService } from './snapshots.service';
import { periodAsked } from './period-param';
import { windowAsked } from './window-param';
import {
  CreateAccountDto,
  PatchAccountDto,
  LinkAddressDto,
  AddBalanceDto,
  AddHoldingDto,
  AddCryptoHoldingDto,
  PatchHoldingDto,
  PatchBalanceDto,
} from './dto';

@Controller('accounts')
export class AccountsController {
  constructor(
    private readonly accounts: AccountsService,
    private readonly performance: AccountPerformanceService,
    private readonly valuation: ValuationService,
    private readonly snapshots: SnapshotsService,
  ) {}

  @Get()
  async list(@CurrentUser() user: AuthUser) {
    return (await this.valuation.computeForUser(user.id)).accounts;
  }

  @Post()
  async create(@CurrentUser() user: AuthUser, @Body() dto: CreateAccountDto) {
    const account = await this.accounts.create(user.id, dto);
    await this.snapshots.runForUser(user.id);
    return account;
  }

  @Patch(':id')
  patch(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: PatchAccountDto) {
    return this.accounts.patch(user.id, id, dto);
  }

  @Delete(':id')
  async remove(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    await this.accounts.remove(user.id, id);
    await this.snapshots.runForUser(user.id);
    return { ok: true };
  }

  // Every account's variation over one window, in one figure each and without the curves.
  // It is what a table of accounts needs to fill a "Var. YTD" column, and it exists as a
  // route of its own because the alternative is that table asking the one below it once
  // per row. Same rule, same function, same reading of the window as the one below.
  //
  // Both read it through `windowAsked`, which is `GET /dashboard`'s own reading: a year
  // when none is named, and a 400 naming the value and the windows when one is named that
  // this application has no window for. Landing an unknown window on `1y` instead is what
  // lets a reader compare a figure over a week with a figure over a year and never know.
  @Get('variations')
  variations(@CurrentUser() user: AuthUser, @Query('window') windowParam?: string) {
    const window: TimeWindow = windowAsked(windowParam, '1y');
    return this.performance.forAllAccounts(user.id, window);
  }

  // One account's own value curve and its Modified Dietz return over a period, for the
  // Performance tab of the accounts screen. A category answers the same question from
  // the dashboard route, which already reads the stored per-category history; an account
  // has no stored history of its own and is valued instead, by the rule that history is
  // written with. The period is a shortcut or two days the reader typed, read exactly as
  // the dashboard reads it (`periodAsked`); the route above serves a table of one figure
  // per row, which no plage drives, and takes the shortcut alone.
  @Get(':id/performance')
  accountPerformance(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Query('window') windowParam?: string,
    @Query('from') fromParam?: string,
    @Query('to') toParam?: string,
  ) {
    return this.performance.forAccount(
      user.id,
      id,
      periodAsked({ window: windowParam, from: fromParam, to: toParam }, '1y'),
    );
  }

  @Post(':id/sync')
  async sync(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    const res = await this.accounts.refresh(user.id, id);
    await this.snapshots.backfillForUser(user.id);
    await this.snapshots.runForUser(user.id);
    return res;
  }

  @Put(':id/address')
  async linkAddress(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: LinkAddressDto,
  ) {
    const account = await this.accounts.linkAddress(user.id, id, dto);
    await this.snapshots.runForUser(user.id);
    return account;
  }

  @Delete(':id/address')
  async unlinkAddress(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    const account = await this.accounts.unlinkAddress(user.id, id);
    await this.snapshots.runForUser(user.id);
    return account;
  }

  @Post(':id/balance')
  async addBalance(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: AddBalanceDto,
  ) {
    const res = await this.accounts.addBalance(user.id, id, dto);
    // From the day the figure is stated for, exactly as the two routes below do when a
    // figure moves. `runForUser` alone only takes today's point, and the walk that
    // rebuilds the history never overwrites a point that was taken live ("Don't overwrite
    // real snapshots" in `SnapshotsService.reconstruct`): a balance stated for the 31st of
    // last month therefore reached today's point and left every live point in between
    // resting on the figure that came before it, for ever. Measured on a real history: a
    // current account fell 2 473,83 EUR on a day nobody moved money, and stayed there for
    // twenty-one stored points. `rewriteFrom` throws those away and recomputes them, which
    // is the whole of the difference.
    await this.snapshots.rewriteFrom(user.id, res.date);
    await this.snapshots.runForUser(user.id);
    return res;
  }

  @Post(':id/holdings')
  async addHolding(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: AddHoldingDto,
  ) {
    const res = await this.accounts.addHolding(user.id, id, dto);
    await this.snapshots.backfillForUser(user.id);
    await this.snapshots.runForUser(user.id);
    return res;
  }

  // Repair a line already held: quantity, amount invested, fees, TER, the declaration
  // that it is worth nothing, and the day it entered the portfolio. Six fields, held one
  // by one in line-repair.test.ts. Replaces the route that could only set the TER, which
  // left a quantity typed wrong with no way back other than deleting the account.
  @Patch(':id/holdings/:holdingId')
  async patchHolding(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Param('holdingId') holdingId: string,
    @Body() dto: PatchHoldingDto,
  ) {
    const { result, from } = await this.accounts.updateHolding(user.id, id, holdingId, dto);
    await this.snapshots.rewriteFrom(user.id, from);
    await this.snapshots.runForUser(user.id);
    return result;
  }

  @Delete(':id/holdings/:holdingId')
  async removeHolding(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Param('holdingId') holdingId: string,
  ) {
    const { result, from } = await this.accounts.removeHolding(user.id, id, holdingId);
    await this.snapshots.rewriteFrom(user.id, from);
    await this.snapshots.runForUser(user.id);
    return result;
  }

  // An order left behind by a deleted line. The history is rewritten from its day because
  // the reconstruction and the performance flows still read it.
  @Delete(':id/lots/:lotId')
  async removeOrphanLot(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Param('lotId') lotId: string,
  ) {
    const { result, from } = await this.accounts.removeOrphanLot(user.id, id, lotId);
    await this.snapshots.rewriteFrom(user.id, from);
    await this.snapshots.runForUser(user.id);
    return result;
  }

  // What the buy orders of this account add up to, for a reader about to state what they
  // have paid into it. Read-only and written nowhere: the reader corrects it and states
  // their own figure through PATCH :id, whose `contributions` field is the stored one.
  // Its own route rather than a field of the accounts list, because it walks the orders
  // of one account and the list answers for every account of a reader.
  @Get(':id/contributions/estimate')
  contributionEstimate(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.accounts.contributionEstimate(user.id, id);
  }

  // The dated balance history, and the two routes that repair one of its lines. Both
  // rewrite the stored history from the day they changed and then re-take the point of
  // today: an account's current value is its most recent balance, and every point since
  // the corrected day was computed from the figure that has just been replaced.
  @Get(':id/balances')
  listBalances(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.accounts.listBalances(user.id, id);
  }

  @Patch(':id/balance/:balanceId')
  async patchBalance(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Param('balanceId') balanceId: string,
    @Body() dto: PatchBalanceDto,
  ) {
    const { result, from } = await this.accounts.updateBalance(user.id, id, balanceId, dto);
    // Only when a figure moved. A call that named what a step was made of and nothing
    // else leaves every stored point resting on the same balances it always did, and
    // this is the route the movements list qualifies a step through: at one click per
    // step, a recomputation of the whole history each time would be the gesture's cost.
    if (from) {
      await this.snapshots.rewriteFrom(user.id, from);
      await this.snapshots.runForUser(user.id);
    }
    return result;
  }

  @Delete(':id/balance/:balanceId')
  async removeBalance(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Param('balanceId') balanceId: string,
  ) {
    const { result, from } = await this.accounts.removeBalance(user.id, id, balanceId);
    await this.snapshots.rewriteFrom(user.id, from);
    await this.snapshots.runForUser(user.id);
    return result;
  }

  @Post(':id/crypto-holding')
  async addCryptoHolding(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: AddCryptoHoldingDto,
  ) {
    const res = await this.accounts.addCryptoHolding(user.id, id, dto);
    await this.snapshots.backfillForUser(user.id);
    await this.snapshots.runForUser(user.id);
    return res;
  }
}
