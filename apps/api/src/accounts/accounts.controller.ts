import { Body, Controller, Delete, Get, Param, Patch, Post } from '@nestjs/common';
import { CurrentUser, type AuthUser } from '../auth/decorators';
import { AccountsService } from './accounts.service';
import { ValuationService } from './valuation.service';
import { SnapshotsService } from './snapshots.service';
import {
  CreateAccountDto,
  PatchAccountDto,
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

  @Post(':id/sync')
  async sync(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    const res = await this.accounts.refresh(user.id, id);
    await this.snapshots.backfillForUser(user.id);
    await this.snapshots.runForUser(user.id);
    return res;
  }

  @Post(':id/balance')
  async addBalance(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: AddBalanceDto,
  ) {
    const res = await this.accounts.addBalance(user.id, id, dto);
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
    await this.snapshots.rewriteFrom(user.id, from);
    await this.snapshots.runForUser(user.id);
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
