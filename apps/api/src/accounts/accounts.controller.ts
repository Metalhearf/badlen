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
  SetTerDto,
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

  // Set/clear a fund line's TER (asset-level), used by the fees page.
  @Patch(':id/holdings/:holdingId/ter')
  async setHoldingTer(
    @CurrentUser() user: AuthUser,
    @Param('holdingId') holdingId: string,
    @Body() dto: SetTerDto,
  ) {
    return this.accounts.setHoldingTer(user.id, holdingId, dto.ter ?? null);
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
