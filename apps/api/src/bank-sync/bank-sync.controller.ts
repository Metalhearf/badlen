import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Query,
  Redirect,
  Req,
  Res,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Request, Response } from 'express';
import { CurrentUser, Public, type AuthUser } from '../auth/decorators';
import type { AppConfig } from '../config/configuration';
import { ThrottleCredentials, trustedRequestIp } from '../common/throttling';
import { BankSyncService } from './bank-sync.service';
import { ChooseBankAccountDto, StartBankAuthDto } from './dto';
import type { Psu } from './enable-banking.client';

// Only the return reads it, and only for the hour a state lasts.
const NONCE_COOKIE = 'bank_sync_nonce';
const NONCE_PATH = '/api/bank-sync/return';

@Controller('bank-sync')
export class BankSyncController {
  constructor(
    private readonly bankSync: BankSyncService,
    private readonly config: ConfigService<AppConfig, true>,
  ) {}

  @Get()
  status(@CurrentUser() user: AuthUser) {
    return this.bankSync.status(user.id);
  }

  @Get('banks')
  banks(@CurrentUser() user: AuthUser, @Query('country') country: unknown, @Req() req: Request) {
    return this.bankSync.banks(user.id, country, this.psu(req));
  }

  @Post(':accountId/link')
  choose(
    @CurrentUser() user: AuthUser,
    @Param('accountId') id: string,
    @Body() dto: ChooseBankAccountDto,
    @Req() req: Request,
  ) {
    return this.bankSync.choose(user.id, id, dto.uid, this.psu(req));
  }

  @Post(':accountId/auth')
  async start(
    @CurrentUser() user: AuthUser,
    @Param('accountId') id: string,
    @Body() dto: StartBankAuthDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const { url, nonce } = await this.bankSync.start(user.id, id, dto, this.psu(req));
    res.cookie(NONCE_COOKIE, nonce, {
      httpOnly: true,
      sameSite: 'lax',
      secure: this.config.get('COOKIE_SECURE', { infer: true }),
      path: NONCE_PATH,
      maxAge: 3_600_000,
    });
    return { url };
  }

  // The relay page sends the browser here from the bank. The signed state names the reader,
  // so the route stands without the session cookie, which may have lapsed at the bank; the
  // nonce cookie set by `start` is what ties the return to the browser that left.
  @Public()
  @ThrottleCredentials()
  @Get('return')
  @Redirect()
  async finish(
    @Query('code') code: unknown,
    @Query('state') state: unknown,
    @Query('error') error: unknown,
    @Req() req: Request,
  ) {
    const nonce = (req.cookies as Record<string, string> | undefined)?.[NONCE_COOKIE];
    return { url: await this.bankSync.finish({ code, state, error }, this.psu(req), nonce) };
  }

  @Post(':accountId/sync')
  sync(@CurrentUser() user: AuthUser, @Param('accountId') id: string, @Req() req: Request) {
    return this.bankSync.sync(user.id, id, this.psu(req));
  }

  @Delete(':accountId')
  disconnect(@CurrentUser() user: AuthUser, @Param('accountId') id: string) {
    return this.bankSync.disconnect(user.id, id);
  }

  // The reader is at the keyboard, so the bank is told so and does not count the call
  // against its unattended allowance.
  private psu(req: Request): Psu {
    const ip =
      trustedRequestIp(
        req.headers,
        this.config.get('TRUSTED_PROXY_HOPS', { infer: true }) ?? 0,
        this.config.get('TRUSTED_PROXY_ADDRESSES', { infer: true }),
      ) || req.ip;
    return { ip, userAgent: req.headers['user-agent'] };
  }
}
