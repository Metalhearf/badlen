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

  // Every account's variation as one figure, so a table does not ask the route below per row.
  @Get('variations')
  variations(@CurrentUser() user: AuthUser, @Query('window') windowParam?: string) {
    const window: TimeWindow = windowAsked(windowParam, '1y');
    return this.performance.forAllAccounts(user.id, window);
  }

  // One account's curve and Modified Dietz return. An account has no stored history of its
  // own, so it is valued by the rule the stored history is written with.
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
    await this.snapshots.backfillForUser(user.id, { lines: { accountId: id } });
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
    // From the stated day: the backfill never overwrites a live point, so a past balance
    // would leave every live point since resting on the figure before it.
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
    await this.snapshots.backfillForUser(user.id, { lines: { id: res.id } });
    await this.snapshots.runForUser(user.id);
    return res;
  }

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

  // Read-only: the reader states their own figure through the account's `contributions`.
  @Get(':id/contributions/estimate')
  contributionEstimate(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.accounts.contributionEstimate(user.id, id);
  }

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
    // Only when a figure moved: labelling a step is one click and recomputes nothing.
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
    await this.snapshots.backfillForUser(user.id, { lines: { id: res.id } });
    await this.snapshots.runForUser(user.id);
    return res;
  }
}
